import type { H3Event } from "h3";
import { publicCmsResource } from "../../shared/publicCmsLog";
import { requestLog } from "./securityLogging";

const readRequestIds = new WeakMap<H3Event, Map<string, string>>();

export function cmsReadRequestId(event: H3Event, resource: string): string | undefined {
  return readRequestIds.get(event)?.get(resource);
}

/** Link the Nuxt request to the ID generated and logged by the responding CMS. */
export function observeCmsFetch(event: H3Event, upstreamFetch: typeof fetch = fetch): typeof fetch {
  return async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const resource = publicCmsResource(new URL(url).pathname);
    if (!resource) return upstreamFetch(input, init);

    const started = performance.now();
    try {
      const response = await upstreamFetch(input, init);
      const upstreamRequestId = response.headers.get("x-request-id");
      if (response.ok && upstreamRequestId) {
        const ids = readRequestIds.get(event) ?? new Map<string, string>();
        ids.set(resource, upstreamRequestId);
        readRequestIds.set(event, ids);
      }
      if (!response.ok) {
        requestLog(event, "error", "nuxt.cms.read_failed", {
          resource,
          status: response.status,
          upstreamRequestId,
          durationMs: performance.now() - started,
          failureKind: "upstream",
        });
      }
      return response;
    } catch (error) {
      requestLog(event, "error", "nuxt.cms.read_failed", {
        resource,
        durationMs: performance.now() - started,
        failureKind: error instanceof Error && error.name === "TimeoutError" ? "timeout" : "network",
      });
      throw error;
    }
  };
}
