import type { ApiExtensionContext } from "@directus/types";
import { z } from "zod";
import type { NewsletterAction, NewsletterStatus } from "../newsletter.ts";

const positiveId = z.number().int().positive();
const listSchema = z.object({
  id: positiveId,
  uuid: z.uuid(),
  type: z.enum(["public", "private"]),
  optin: z.literal("double"),
  status: z.literal("active"),
});
const searchSchema = z.object({
  total: z.number().int().nonnegative(),
  results: z.array(
    z.object({
      id: positiveId,
      email: z.string(),
      uuid: z.uuid(),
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

export const websiteSignup = z
  .strictObject({
    email: z.email().max(254).toLowerCase(),
    name: z.string().trim().max(255).optional(),
    listUuids: z.array(z.uuid()).max(50),
    useDefault: z.boolean(),
  })
  .refine((value) => value.useDefault || value.listUuids.length > 0);

type WebsiteSignup = z.infer<typeof websiteSignup>;

type NewsletterMail = {
  mailer: object;
  send: InstanceType<ApiExtensionContext["services"]["MailService"]>["send"];
};

export function listmonk(env: Record<string, unknown>, mail: NewsletterMail, fetcher = fetch) {
  // Read the decision from the same immutable transport that will send the link.
  const mode: unknown = Reflect.get(mail.mailer, "slkSendMode");
  if (mode !== "live" && mode !== "simulated") throw new NewsletterFailure("transport", "configuration");
  async function sendConfirmation(email: string, url?: URL) {
    const accepted = await mail.send({
      to: email,
      subject: "Bitte bestätige deine Newsletter-Anmeldung bei Stadt.Land.Klima!",
      template: { name: "email-template-newsletter", data: { url: url?.href } },
    });
    if (accepted == null) throw new NewsletterFailure("mail_cancelled", "application");
  }

  // The simulation sink never needs provider credentials or a reusable link.
  if (mode === "simulated") {
    return async (email: string, action: NewsletterAction | "status" | WebsiteSignup): Promise<NewsletterStatus> => {
      if (action === "status") return { state: "not_subscribed", canRequest: true };
      if (action === "unsubscribe") throw new NewsletterFailure("simulated", "configuration");
      await sendConfirmation(email);
      return { state: "pending", canRequest: true, confirmationRequested: true };
    };
  }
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
      headers.set("Authorization", authorization);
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
    // Keep the account panel conservative if another double opt-in is pending.
    const otherPending = subscriber?.lists.some(
      (list) => list.id !== listId && list.optin === "double" && list.subscription_status === "unconfirmed",
    );
    return {
      subscriber,
      id: subscriber?.id,
      status: { state, canRequest: state !== "blocked" && state !== "subscribed" && !otherPending },
    };
  }

  async function getList() {
    const list = await request("list", "/api/lists/" + listId, listSchema);
    if (list.id !== listId || list.type !== "public") throw new NewsletterFailure("list_mismatch", "configuration");
    return list;
  }

  async function websiteLists(signup: WebsiteSignup) {
    const { results } = await request(
      "list",
      "/api/lists?page=1&per_page=100",
      z.object({
        results: z.array(
          z.object({
            id: positiveId,
            uuid: z.uuid(),
            type: z.string(),
            optin: z.string(),
            status: z.string(),
          }),
        ),
      }),
    );
    return [...new Set(signup.listUuids)].map((uuid) => {
      const list = listSchema.safeParse(results.find((row) => row.uuid === uuid));
      if (
        !list.success ||
        (signup.useDefault ? signup.listUuids.length !== 1 || list.data.id !== listId : list.data.type !== "public")
      )
        throw new NewsletterFailure("list_mismatch", "validation", 422);
      return list.data;
    });
  }

  return async (email: string, action: NewsletterAction | "status" | WebsiteSignup): Promise<NewsletterStatus> => {
    if (typeof action === "object" && !action.listUuids.length)
      throw new NewsletterFailure("list_missing", "configuration");
    const { id, status, subscriber } = await lookup(email, "lookup");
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
    // A stale account click must never re-enrol a user who has since withdrawn.
    const website = typeof action === "object" ? action : undefined;
    if (
      status.state === "blocked" ||
      (!website && (!status.canRequest || (action === "resend") !== (status.state === "pending")))
    )
      return status;
    const lists = website ? await websiteLists(website) : [await getList()];
    const membership = (target: number) => subscriber?.lists.find((row) => row.id === target)?.subscription_status;
    const pending = lists.filter((list) => membership(list.id) !== "confirmed");
    if (!pending.length) return status;

    // Listmonk 6.2 can send its own email on both subscriber creation and update.
    // Create without any lists, disabling automatic mail. Only the non-mailing
    // bulk membership operation may attach lists, always as unconfirmed.
    let subscriberId = id;
    if (!subscriberId) {
      const created = await request("create", "/api/subscribers", z.object({ id: positiveId }), "POST", {
        email,
        name: website?.name || email,
        status: "enabled",
        lists: [],
        preconfirm_subscriptions: true,
      });
      subscriberId = created.id;
    }
    const add = pending.filter((list) => membership(list.id) !== "unconfirmed");
    if (add.length) {
      await request("membership", "/api/subscribers/lists", z.literal(true), "PUT", {
        ids: [subscriberId],
        target_list_ids: add.map((list) => list.id),
        action: "add",
        status: "unconfirmed",
      });
    }
    const verified = (await lookup(email, "verify")).subscriber;
    if (
      !verified ||
      verified.id !== subscriberId ||
      verified.status !== "enabled" ||
      pending.some(
        (list) =>
          !verified.lists.some(
            (row) => row.id === list.id && row.optin === "double" && row.subscription_status === "unconfirmed",
          ),
      )
    )
      throw new NewsletterFailure("confirmation_unverified", "upstream");
    const url = new URL(endpoint + "/subscription/optin/" + verified.uuid);
    for (const list of pending) url.searchParams.append("l", list.uuid);
    await sendConfirmation(email, url);
    return { state: "pending", canRequest: true, confirmationRequested: true };
  };
}
