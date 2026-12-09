import { requestLog, systemLog } from "./securityLogging";
import { cmsReadRequestId } from "./publicCmsObservation";
import type { z } from "zod";
import { createError, type H3Event } from "h3";

/** Validate and project external CMS values. Never include failed records in errors. */
export function parseCms<S extends z.ZodType>(
  schema: S,
  input: unknown,
  event?: H3Event,
  resource?: string,
): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    if (event) {
      requestLog(event, "error", "nuxt.cms.validation_failed", {
        resource,
        upstreamRequestId: resource ? cmsReadRequestId(event, resource) : undefined,
        failureKind: "validation",
      });
    } else systemLog("warn", "app.server.utils.parseCms.parseCms.degraded");
    throw createError({ statusCode: 502, statusMessage: "Invalid content response" });
  }
  return result.data;
}
