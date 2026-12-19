import { CLIENT_FAILURE_CATEGORIES, CLIENT_OPERATIONS } from "../../../shared/securityLog";
import { createError, defineEventHandler, setResponseStatus } from "h3";
import { z } from "zod";
import { SECURITY_CLIENT_EVENTS } from "../../../shared/securityClientEvents";
import { readRequestBody } from "../../utils/readRequestBody";
import { rateLimit } from "../../utils/rateLimit";
import { requestLog } from "../../utils/securityLogging";

export default defineEventHandler(async (event) => {
  if (!(await rateLimit(event, "client-event"))) throw createError({ statusCode: 429 });
  const body = z
    .strictObject({
      event: z.enum(SECURITY_CLIENT_EVENTS),
      category: z.enum(CLIENT_FAILURE_CATEGORIES).optional(),
      operation: z.enum(CLIENT_OPERATIONS).optional(),
    })
    .safeParse(await readRequestBody(event, 2048));
  if (!body.success) throw createError({ statusCode: 400, statusMessage: "Invalid client diagnostic" });
  // Browser reports are untrusted signals, not a way for anonymous clients to fire error alarms.
  const cancelled =
    body.data.category === "navigation_cancelled" &&
    body.data.event === "client.promise_unhandled" &&
    body.data.operation === "navigation";
  requestLog(event, cancelled ? "info" : "warn", body.data.event, {
    outcome: cancelled ? "rejected" : "failed",
    resource: body.data.category,
    operation: body.data.operation,
  });
  setResponseStatus(event, 202);
  return { accepted: true };
});
