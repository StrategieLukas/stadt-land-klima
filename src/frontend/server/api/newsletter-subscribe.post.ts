import { requestLog, requestFailure } from "../utils/securityLogging";
import { requestErrorStatus } from "~/shared/requestError";
import { z } from "zod";
import { NewsletterRequestSchema } from "~/shared/contracts/submissions";
import { abuseProtection } from "../utils/abuseProtection";
import { verifyAltcha } from "../utils/verifyAltcha";
import { verifyMathChallenge } from "../utils/verifyMathChallenge";
import { rateLimit } from "../utils/rateLimit";
export default defineEventHandler(async (event) => {
  // Rate limit: see server/utils/rateLimitConfig.ts
  if (!(await rateLimit(event, "newsletter"))) {
    throw createError({ statusCode: 429, message: "Zu viele Anfragen. Bitte versuche es später erneut." });
  }
  const parsedBody = NewsletterRequestSchema.safeParse(await readRequestBody(event, 64 * 1024));
  if (!parsedBody.success) throw createError({ statusCode: 400, statusMessage: "Invalid subscription" });
  const { email, name, listIds, mathChallenge, altcha } = parsedBody.data;
  const { hmacKey, devMode } = abuseProtection();
  if (
    !verifyMathChallenge(mathChallenge.token, mathChallenge.answer, hmacKey, "newsletter", devMode) ||
    !(await verifyAltcha(altcha, hmacKey, { devMode, purpose: "newsletter" }))
  ) {
    throw createError({ statusCode: 403, statusMessage: "Newsletter verification required" });
  }

  const config = useRuntimeConfig();
  const endpoint = config.listmonkEndpoint?.replace(/\/+$/, "");
  const username = config.listmonkApiUsername as string | undefined;
  const token = config.listmonkApiToken as string | undefined;
  const defaultListId = config.listmonkListId as string | undefined;

  if (
    !config.directusServerUrl ||
    !config.directusFrontendServerToken ||
    (listIds && (!endpoint || !username || !token))
  ) {
    requestLog(event, "error", "nuxt.newsletter.configuration_failed", {
      outcome: "failed",
      failureKind: "configuration",
    });
    throw createError({ statusCode: 503, message: "Newsletter-Dienst nicht konfiguriert." });
  }

  // An empty selection is only valid for a simulated default signup.
  // The trusted Directus transport rejects it before any live provider call.
  let listUuids: string[] = [];
  if (endpoint && username && token) {
    const targetIds = listIds ?? [Number(defaultListId)];
    if (!listIds && (!Number.isSafeInteger(Number(defaultListId)) || Number(defaultListId) <= 0)) {
      requestLog(event, "error", "nuxt.newsletter.configuration_failed", {
        outcome: "failed",
        failureKind: "configuration",
      });
      throw createError({ statusCode: 503, statusMessage: "Newsletter configuration unavailable" });
    }

    // Resolve list IDs → UUIDs (required by the public subscription endpoint)
    const credentials = Buffer.from(`${username}:${token}`).toString("base64");
    let lists: { id: number; uuid: string; type: string }[];
    try {
      const listsResult = z
        .object({
          data: z.object({
            results: z.array(z.object({ id: z.number().int(), uuid: z.string().min(1), type: z.string() })),
          }),
        })
        .parse(
          await $fetch<unknown>(`${endpoint}/api/lists`, {
            timeout: 10_000,
            redirect: "error",
            headers: { Authorization: `Basic ${credentials}` },
            query: { page: 1, per_page: 100 },
          }),
        );
      lists = listsResult.data.results;
    } catch (error) {
      requestFailure(event, "nuxt.newsletter.lists_failed", error);
      throw createError({ statusCode: 502, statusMessage: "Newsletter service unavailable" });
    }

    // Only the server-owned default can target a private list.
    listUuids = targetIds.map((id) => {
      const list = lists.find((item) => item.id === id && (!listIds || item.type === "public"));
      if (!list) {
        if (!listIds)
          requestLog(event, "error", "nuxt.newsletter.configuration_failed", {
            outcome: "failed",
            failureKind: "configuration",
          });
        throw createError({ statusCode: listIds ? 400 : 503, statusMessage: "Invalid newsletter list" });
      }
      return list.uuid;
    });
  }

  // Never call a provider signup API. Only Directus can prepare the opt-in
  // link and deliver it through the deployment's guarded mail transport.
  try {
    const cms = config.directusServerUrl.replace(/\/+$/, "");
    const response = await $fetch<unknown>(`${cms}/consent/newsletter/website`, {
      method: "POST",
      redirect: "error",
      retry: 0,
      timeout: 45_000,
      headers: { Authorization: `Bearer ${config.directusFrontendServerToken}` },
      body: { email: email.trim(), name: name?.trim(), listUuids, useDefault: !listIds },
    });
    z.strictObject({ success: z.literal(true) }).parse(response);
  } catch (err: unknown) {
    const status = requestErrorStatus(err);
    if (status === 403 || status === 404 || status === 503) {
      requestFailure(event, "nuxt.newsletter.subscription_failed", err);
      throw createError({ statusCode: 503, statusMessage: "Newsletter service unavailable" });
    }
    if (status === 429) throw createError({ statusCode: 429, statusMessage: "Too many requests" });
    if (status === 400 || status === 422) {
      requestLog(event, "warn", "nuxt.newsletter.subscription_rejected", { status, outcome: "rejected" });
      throw createError({ statusCode: 422, statusMessage: "Subscription rejected" });
    }
    requestFailure(event, "nuxt.newsletter.subscription_failed", err);
    throw createError({ statusCode: 502, statusMessage: "Newsletter service unavailable" });
  }

  requestLog(event, "info", "nuxt.newsletter.subscription_requested", { count: listUuids.length, outcome: "success" });
  return { success: true, alreadySubscribed: false };
});
