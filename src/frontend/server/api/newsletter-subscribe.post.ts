import { requestLog, requestFailure } from "../utils/securityLogging";
import { requestErrorStatus } from "~/shared/requestError";
import { z } from "zod";
import { NewsletterRequestSchema } from "~/shared/contracts/submissions";
import { rateLimit } from "../utils/rateLimit";
export default defineEventHandler(async (event) => {
  // Rate limit: see server/utils/rateLimitConfig.ts
  if (!(await rateLimit(event, "newsletter"))) {
    throw createError({ statusCode: 429, message: "Zu viele Anfragen. Bitte versuche es später erneut." });
  }
  const parsedBody = NewsletterRequestSchema.safeParse(await readRequestBody(event, 64 * 1024));
  if (!parsedBody.success) throw createError({ statusCode: 400, statusMessage: "Invalid subscription" });
  const { email, name, listIds } = parsedBody.data;
  const config = useRuntimeConfig();
  const endpoint = config.listmonkEndpoint?.replace(/\/+$/, "");
  const username = config.listmonkApiUsername as string | undefined;
  const token = config.listmonkApiToken as string | undefined;
  const defaultListId = config.listmonkListId as string | undefined;

  if (!endpoint || !username || !token) {
    requestLog(event, "error", "nuxt.newsletter.configuration_failed", {
      outcome: "failed",
      failureKind: "configuration",
    });
    throw createError({ statusCode: 503, message: "Newsletter-Dienst nicht konfiguriert." });
  }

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
  const listUuids = targetIds.map((id) => {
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

  // Use the public subscription endpoint — handles double opt-in and sends confirmation mail
  try {
    const response = await $fetch<unknown>(`${endpoint}/api/public/subscription`, {
      method: "POST",
      redirect: "error",
      retry: 0,
      timeout: 10_000,
      headers: { "Content-Type": "application/json" },
      body: {
        email: email.trim(),
        name: name?.trim() || email.trim(),
        list_uuids: listUuids,
      },
    });
    // A negative acknowledgement proves neither delivery nor existing membership.
    z.object({ data: z.union([z.literal(true), z.object({ has_optin: z.literal(true) })]) }).parse(response);
  } catch (err: unknown) {
    const status = requestErrorStatus(err);
    if (status === 409) {
      requestLog(event, "info", "nuxt.newsletter.subscription_unchanged", { outcome: "success" });
      return { success: true, alreadySubscribed: true };
    }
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
