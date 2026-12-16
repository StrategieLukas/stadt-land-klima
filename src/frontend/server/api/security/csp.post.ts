import { systemLog } from "../../utils/securityLogging";
import { createError, defineEventHandler, setResponseStatus } from "h3";
import { readRequestBody } from "../../utils/readRequestBody";
import { rateLimit } from "../../utils/rateLimit";

// Keep bounded aggregate counts only. Reports can contain candidate URLs, tokens,
// script samples and arbitrary attacker text: none of those belong in logs.
const counts = new Map<string, number>();
const directives = new Set([
  "script-src",
  "script-src-elem",
  "script-src-attr",
  "style-src",
  "style-src-elem",
  "style-src-attr",
  "img-src",
  "font-src",
  "media-src",
  "connect-src",
  "frame-src",
  "frame-ancestors",
  "worker-src",
  "default-src",
  "object-src",
  "base-uri",
  "form-action",
]);
let scheduled = false;
function flush() {
  for (const [resource, count] of counts) systemLog("warn", "nuxt.security.csp_blocked", { resource, count });
  counts.clear();
  scheduled = false;
}
const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
export default defineEventHandler(async (event) => {
  if (!(await rateLimit(event, "csp-report"))) throw createError({ statusCode: 429 });
  const body = await readRequestBody(event, 16_384);
  const reports = Array.isArray(body) ? body.slice(0, 20) : [body];
  for (const report of reports) {
    const outer = record(report);
    const payload = record(outer["csp-report"] ?? outer.body ?? outer);
    const directive = payload["effective-directive"] ?? payload.effectiveDirective;
    if (typeof directive !== "string" || !/^[a-z-]{1,60}$/.test(directive)) continue;
    const key = directives.has(directive) ? directive : "other";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  // Release the last batch even if no further reports arrive. Retain no request context.
  if (!scheduled && counts.size) {
    scheduled = true;
    setTimeout(flush, 60_000).unref();
  }
  setResponseStatus(event, 204);
  return null;
});
