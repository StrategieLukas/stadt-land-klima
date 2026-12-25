import { z } from "zod";
import { RegistrationRequestSchema } from "~/shared/contracts/submissions";
import { requestErrorData, requestErrorStatus } from "~/shared/requestError";
import { createSlug } from "~/shared/slugify";
import { abuseProtection } from "../utils/abuseProtection";
import { rateLimit } from "../utils/rateLimit";
import { registrationMunicipalities } from "../utils/registrationMunicipality";
import { requestFailure, requestLog } from "../utils/securityLogging";
import { sendDirectusMailFlow } from "../utils/sendDirectusMailFlow";
import { verifyAltcha } from "../utils/verifyAltcha";
import { verifyMathChallenge } from "../utils/verifyMathChallenge";

const RegistrationResult = z.object({ name: z.string(), notify: z.boolean(), membersNotified: z.boolean() });
const RegistrationFailure = z.object({ code: z.string() });

function registrationError(statusCode: number, errorKey: string, failedStep?: "user" | "team" | "email") {
  return createError({
    statusCode,
    statusMessage: "Registration failed",
    data: { errorKey, failedStep },
  });
}

export default defineEventHandler(async (event) => {
  if (!(await rateLimit(event, "register"))) throw registrationError(429, "localteam.register.error.rate_limit");
  const parsed = RegistrationRequestSchema.safeParse(await readRequestBody(event));
  if (!parsed.success) throw registrationError(400, "localteam.register.error.invalid");
  const { altcha, mathChallenge, ...body } = parsed.data;

  const { hmacKey, devMode } = abuseProtection();
  if (!verifyMathChallenge(mathChallenge.token, mathChallenge.answer, hmacKey, "register", devMode)) {
    throw registrationError(400, "localteam.register.error.challenge");
  }
  if (!(await verifyAltcha(altcha, hmacKey, { devMode, purpose: "register" }))) {
    throw registrationError(400, "localteam.register.error.challenge");
  }

  const config = useRuntimeConfig();
  const directusUrl = config.directusServerUrl || "http://directus:8055";
  const adminToken = config.directusAdminToken;
  if (!adminToken) throw registrationError(503, "generic.technical_error");
  const headers = { Authorization: `Bearer ${adminToken}` };

  let registration: z.infer<typeof RegistrationResult>;
  try {
    const { legacyName, registrationArs, keys, matches } = await registrationMunicipalities(
      body.ars,
      body.municipalityName,
    );
    if (matches.filter((row) => row.localteam_id).length > 1)
      throw createError({ statusCode: 409, data: { code: "REGISTRATION_TEAM_CHANGED" } });
    registration = RegistrationResult.parse(
      await $fetch(`${directusUrl}/localteam-registration`, {
        method: "POST",
        headers,
        redirect: "error",
        retry: 0,
        body: { ...body, ars: registrationArs, keys, legacyName, slug: createSlug(body.municipalityName) },
      }),
    );
  } catch (error) {
    const failure = RegistrationFailure.safeParse(requestErrorData(error));
    if (requestErrorStatus(error) === 409 && failure.success) {
      if (failure.data.code === "REGISTRATION_TEAM_CHANGED") {
        throw registrationError(409, "localteam.register.error.team_changed", "team");
      }
      if (failure.data.code === "REGISTRATION_EMAIL_EXISTS") {
        throw registrationError(409, "localteam.register.error.email_registered", "user");
      }
    }
    requestFailure(event, "app.server.api.register-municipality.post.failed", error);
    throw registrationError(503, "generic.technical_error");
  }

  const steps = { user: true, team: true, email: body.mode === "join", notify: registration.notify, welcome: false };
  if (body.mode === "join") return { success: true, steps, membersNotified: registration.membersNotified };

  let passwordResetUrl: string | null = null;
  try {
    const reset = z.object({ url: z.url() }).parse(
      await $fetch(`${directusUrl}/generate-reset-link`, {
        method: "POST",
        headers,
        redirect: "error",
        body: { email: body.email },
      }),
    );
    passwordResetUrl = reset.url;
  } catch {
    requestLog(event, "warn", "nuxt.registration.reset_link_fallback");
    try {
      await $fetch(`${directusUrl}/auth/password/request`, { method: "POST", body: { email: body.email } });
    } catch {
      requestLog(event, "error", "nuxt.registration.reset_mail_failed");
    }
  }

  try {
    await sendDirectusMailFlow(config.directusFlowWelcomeEmail, directusUrl, adminToken, {
      to: body.email,
      subject: `Willkommen bei Stadt.Land.Klima! – Dein Lokalteam für ${registration.name} ist eingerichtet`,
      template: "email-template-welcome-new-localteam",
      data: {
        firstName: body.firstName,
        municipalityName: registration.name,
        passwordResetUrl,
        tutorialUrl: config.welcomeEmailTutorialUrl || "",
        calendarUrl: config.welcomeEmailCalendarUrl || "",
        signalUrl: config.welcomeEmailSignalUrl || "",
        backendUrl: config.directusPublicUrl || "https://directus.stadt-land-klima.de",
      },
    });
    steps.welcome = true;
    steps.email = Boolean(passwordResetUrl);
  } catch {
    requestLog(event, "error", "nuxt.registration.welcome_mail_failed");
    if (passwordResetUrl) {
      try {
        await $fetch(`${directusUrl}/auth/password/request`, { method: "POST", body: { email: body.email } });
      } catch {
        requestLog(event, "error", "nuxt.registration.reset_mail_failed");
      }
    }
  }
  return { success: true, steps, membersNotified: false };
});
