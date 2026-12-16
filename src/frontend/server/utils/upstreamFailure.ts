import { randomUUID } from "node:crypto";
import type { H3Event } from "h3";
import { logId } from "../../shared/securityLog";

/** Never reuse upstream headers, status text, request IDs, or error representations. */
export function upstreamFailure(event: H3Event, status: number): Response {
  const candidate = logId(event.context.securityLogRequestId);
  const requestId = typeof candidate === "string" && candidate.length === 36 ? candidate : randomUUID();
  event.context.securityLogRequestId = requestId;
  const error = status >= 500 ? "SERVICE_UNAVAILABLE" : "REQUEST_REJECTED";
  return new Response(event.method === "HEAD" ? null : JSON.stringify({ error, requestId }), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Request-ID": requestId,
    },
  });
}

export function upstreamReason(value: unknown) {
  switch (value) {
    case "verified_distribution_missing":
    case "verified_greenness_timeseries_missing":
    case "verified_downtown_timeseries_missing":
      return value;
    default:
      return undefined;
  }
}

/** Extract only known machine codes. A slow or oversized diagnostic must not block failover. */
export async function readUpstreamReason(response: Response) {
  if (!response.body) return;
  if (
    response.status !== 503 ||
    !/^application\/(?:[\w.+-]+\+)?json\b/i.test(response.headers.get("content-type") ?? "")
  ) {
    void response.body.cancel().catch(() => {});
    return;
  }
  const reader = response.body.getReader();
  const cancel = () => {
    void reader.cancel().catch(() => {});
  };
  const timer = setTimeout(cancel, 200);
  try {
    const bytes = Buffer.alloc(4096);
    let offset = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength > bytes.length - offset) return;
      bytes.set(value, offset);
      offset += value.byteLength;
    }
    const data: unknown = JSON.parse(bytes.toString("utf8", 0, offset));
    if (data && typeof data === "object" && "reason" in data) return upstreamReason(data.reason);
  } catch {
    // Invalid and interrupted bodies carry no diagnostic. The HTTP status still applies.
  } finally {
    clearTimeout(timer);
    cancel();
  }
  return undefined;
}
