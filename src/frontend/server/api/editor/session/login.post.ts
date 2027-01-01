import { requestLog } from "../../../utils/securityLogging";
import { createError, defineEventHandler, setResponseHeader } from "h3";
import { z } from "zod";
import { editorMutationOrigin, openEditorSession } from "../../../utils/editorSession";
import { loginEditor } from "../../../utils/editorUpstream";
import { readRequestBody } from "../../../utils/readRequestBody";
import { rateLimit } from "../../../utils/rateLimit";
export default defineEventHandler(async (event) => {
  editorMutationOrigin(event);
  if (!(await rateLimit(event, "editor-login"))) throw createError({ statusCode: 429 });
  setResponseHeader(event, "Cache-Control", "private, no-store");
  const body = z
    .strictObject({
      email: z.email().max(255),
      password: z.string().min(1).max(4096),
      otp: z
        .string()
        .regex(/^\d{6}$/)
        .optional(),
    })
    .safeParse(await readRequestBody(event, 8192));
  if (!body.success) throw createError({ statusCode: 400 });
  let session;
  try {
    session = await loginEditor(body.data.email, body.data.password, body.data.otp);
  } catch (error) {
    const upstream = z
      .object({ data: z.object({ errors: z.array(z.object({ extensions: z.object({ code: z.string() }) })) }) })
      .safeParse(error);
    if (upstream.success && upstream.data.data.errors.some(({ extensions }) => extensions.code === "INVALID_OTP")) {
      throw createError({ statusCode: 401, data: { code: "OTP_REQUIRED" } });
    }
    if (
      upstream.success &&
      upstream.data.data.errors.some(({ extensions }) =>
        ["CONSENT_NOT_ACCEPTED", "CONSENT_CONFIGURATION_ERROR"].includes(extensions.code),
      )
    ) {
      throw createError({ statusCode: 403, data: { code: "AGREEMENTS_REQUIRED" } });
    }
    throw createError({ statusCode: 401, statusMessage: "Invalid user credentials" });
  }
  const result = await openEditorSession(event, session);
  requestLog(event, "info", "nuxt.auth.login", { outcome: "success" });
  return result;
});
