import { z } from "zod";
import type { NewsletterAction, NewsletterStatus } from "../newsletter.ts";

const positiveId = z.number().int().positive();
const listSchema = z.object({
  id: positiveId,
  uuid: z.uuid(),
  type: z.literal("public"),
  optin: z.literal("double"),
  status: z.literal("active"),
});
const searchSchema = z.object({
  total: z.number().int().nonnegative(),
  results: z.array(
    z.object({
      id: positiveId,
      email: z.string(),
      status: z.enum(["enabled", "disabled", "blocklisted"]),
      lists: z.array(
        z.object({
          id: positiveId,
          optin: z.enum(["single", "double"]),
          subscription_status: z.enum(["confirmed", "unconfirmed", "unsubscribed"]),
        }),
      ),
    }),
  ),
});

export class NewsletterFailure extends Error {
  constructor(
    readonly reason: string,
    readonly kind: "network" | "timeout" | "upstream" | "configuration" | "validation" | "application",
    readonly status?: number,
  ) {
    super(reason);
  }
}

export function listmonk(env: Record<string, unknown>, fetcher = fetch) {
  const { LISTMONK_ENDPOINT, LISTMONK_API_USERNAME, LISTMONK_API_TOKEN, LISTMONK_LIST_ID } = env;
  const listId = Number(LISTMONK_LIST_ID);
  const base =
    typeof LISTMONK_ENDPOINT === "string" && URL.canParse(LISTMONK_ENDPOINT) ? new URL(LISTMONK_ENDPOINT) : null;
  if (
    !base ||
    base.protocol !== "https:" ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    typeof LISTMONK_API_USERNAME !== "string" ||
    !LISTMONK_API_USERNAME.trim() ||
    typeof LISTMONK_API_TOKEN !== "string" ||
    !LISTMONK_API_TOKEN.trim() ||
    !Number.isSafeInteger(listId) ||
    listId < 1
  ) {
    throw new NewsletterFailure("configuration", "configuration");
  }
  const endpoint = base.href.replace(/\/+$/, "");
  const authorization = "Basic " + Buffer.from(LISTMONK_API_USERNAME + ":" + LISTMONK_API_TOKEN).toString("base64");

  async function request<T>(
    step: string,
    path: string,
    schema: z.ZodType<T>,
    method = "GET",
    body?: unknown,
  ): Promise<T> {
    const signal = AbortSignal.timeout(6000);
    try {
      const headers = new Headers({ Accept: "application/json" });
      if (path !== "/api/public/subscription") headers.set("Authorization", authorization);
      if (body) headers.set("Content-Type", "application/json");
      const response = await fetcher(endpoint + path, {
        method,
        headers,
        signal,
        redirect: "manual",
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new NewsletterFailure(step + "_http", "upstream", response.status);
      }
      const result = z.object({ data: schema }).safeParse(await response.json());
      if (!result.success) throw new NewsletterFailure(step + "_response", "upstream", response.status);
      return result.data.data;
    } catch (error) {
      if (error instanceof NewsletterFailure) throw error;
      if (signal.aborted) throw new NewsletterFailure(step + "_timeout", "timeout");
      if (error instanceof SyntaxError) throw new NewsletterFailure(step + "_response", "upstream");
      throw new NewsletterFailure(step + "_network", "network");
    }
  }

  async function lookup(email: string, step: "lookup" | "verify") {
    // Listmonk searches both names and emails with a case-insensitive regular
    // expression. Never use its SQL query option or act on a name match.
    const search = "^" + email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$";
    const params = new URLSearchParams({ search, per_page: "10" });
    const { total, results } = await request(step, "/api/subscribers?" + params, searchSchema);
    const matches = results.filter((row) => row.email.trim().toLowerCase() === email);
    if (total !== results.length || matches.length > 1) throw new NewsletterFailure(step + "_ambiguous", "upstream");
    const subscriber = matches[0];
    const memberships = subscriber?.lists.filter((list) => list.id === listId) ?? [];
    if (memberships.length > 1) throw new NewsletterFailure(step + "_ambiguous", "upstream");
    const membership = memberships[0]?.subscription_status;
    const state: NewsletterStatus["state"] =
      subscriber && subscriber.status !== "enabled"
        ? "blocked"
        : membership === "confirmed"
          ? "subscribed"
          : membership === "unconfirmed"
            ? "pending"
            : membership === "unsubscribed"
              ? "unsubscribed"
              : "not_subscribed";
    // In Listmonk 6.2 the public and resend endpoints can both include ALL
    // pending double opt-ins. Do not send a link that could confirm another list.
    const otherPending = subscriber?.lists.some(
      (list) => list.id !== listId && list.optin === "double" && list.subscription_status === "unconfirmed",
    );
    return {
      id: subscriber?.id,
      status: { state, canRequest: state !== "blocked" && state !== "subscribed" && !otherPending },
    };
  }

  async function getList() {
    const list = await request("list", "/api/lists/" + listId, listSchema);
    if (list.id !== listId) throw new NewsletterFailure("list_mismatch", "configuration");
    return list;
  }

  return async (email: string, action: NewsletterAction | "status"): Promise<NewsletterStatus> => {
    const { id, status } = await lookup(email, "lookup");
    if (action === "status") {
      // Check the configured list before offering signup. Keep withdrawal
      // available for existing memberships even if the list has changed.
      if (status.canRequest && status.state !== "pending") await getList();
      return status;
    }
    if (action === "unsubscribe") {
      if (!id || (status.state !== "subscribed" && status.state !== "pending")) return status;
      await request("unsubscribe", "/api/subscribers/lists", z.literal(true), "PUT", {
        ids: [id],
        target_list_ids: [listId],
        action: "unsubscribe",
      });
      const result = await lookup(email, "verify");
      if (result.id !== id || result.status.state !== "unsubscribed")
        throw new NewsletterFailure("unsubscribe_unverified", "upstream");
      return result.status;
    }
    // A stale click must never re-enrol a user who has since withdrawn.
    if (!status.canRequest || (action === "resend") !== (status.state === "pending")) return status;
    const list = await getList();
    const ack = await request(
      "confirmation",
      "/api/public/subscription",
      z.object({ has_optin: z.boolean() }),
      "POST",
      {
        email,
        list_uuids: [list.uuid],
      },
    );
    if (!ack.has_optin) throw new NewsletterFailure("confirmation_not_requested", "upstream");
    const result = await lookup(email, "verify");
    if ((id && result.id !== id) || !["pending", "subscribed"].includes(result.status.state))
      throw new NewsletterFailure("confirmation_unverified", "upstream");
    return { ...result.status, confirmationRequested: result.status.state === "pending" };
  };
}
