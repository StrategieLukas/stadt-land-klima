import { createHash } from "node:crypto";
import type { Accountability, ApiExtensionContext } from "@directus/types";
import type { Request, Response, Router } from "express";
import { z } from "zod";
import { consumeAccountQuota, maxWindow, pruneAccountQuotas } from "./quota.ts";
import { extensionLog } from "../../../../shared/securityLogger.ts";
import type { NewsletterAction, NewsletterStatus } from "../newsletter.ts";
import { listmonk, NewsletterFailure, websiteSignup } from "./listmonk.ts";

type Context = Pick<ApiExtensionContext, "database" | "env" | "logger" | "services" | "getSchema">;
type Action = NewsletterAction | "status";
type AccountRequest = Request & { accountability?: Accountability };
const bodySchema = z.strictObject({ action: z.enum(["subscribe", "resend", "unsubscribe"]) });

// All entry points lock the same normalised address until provider verification
// and transport handoff finish. Keep quota debits even on provider failure.
async function syncAddress(
  trx: Context["database"],
  email: string,
  sync: () => Promise<NewsletterStatus>,
  website = false,
) {
  const subject = createHash("sha256").update(email).digest("hex");
  await trx.raw("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", ["slk-newsletter:" + subject]);
  if (website && !(await consumeAccountQuota(trx, subject, ["newsletter-confirmation"])))
    throw new NewsletterFailure("rate_limit", "validation", 429);
  const result = await Promise.resolve()
    .then(sync)
    .then(
      (value) => ({ value }),
      (error: unknown) => ({ error }),
    );
  await pruneAccountQuotas(trx);
  return result;
}

export async function syncWebsiteNewsletter(
  database: Context["database"],
  email: string,
  sync: () => Promise<NewsletterStatus>,
) {
  const outcome = await database.transaction((trx) => syncAddress(trx, email, sync, true));
  if ("error" in outcome) throw outcome.error;
  return outcome.value;
}

// A resend and a cancellation must not interleave across CMS replicas. Lock
// only newsletter operations for this account, never the Directus user row.
export async function syncAccountNewsletter(
  database: Context["database"],
  user: string,
  action: Action,
  sync: (email: string, action: Action) => Promise<NewsletterStatus>,
) {
  const key = action === "status" ? "newsletter-status" : "newsletter-manage";
  const limits = action === "subscribe" || action === "resend" ? [key, "newsletter-confirmation"] : [key];
  const outcome = await database.transaction(async (trx) => {
    await trx.raw("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", ["slk-newsletter:" + user]);
    const account = await trx("directus_users").where({ id: user, status: "active" }).first("email");
    if (!account) throw new NewsletterFailure("inactive", "validation", 401);
    const email = z.email().max(254).safeParse(account.email?.trim().toLowerCase());
    if (!email.success) throw new NewsletterFailure("account_email", "validation", 422);
    if (!(await consumeAccountQuota(trx, user, limits))) throw new NewsletterFailure("rate_limit", "validation", 429);
    return syncAddress(trx, email.data, () => sync(email.data, action));
  });
  if ("error" in outcome) throw outcome.error;
  return outcome.value;
}

export function registerNewsletter(router: Router, { database, env, logger, services, getSchema }: Context) {
  async function sync(email: string, action: Action | z.infer<typeof websiteSignup>) {
    const mail = new services.MailService({ schema: await getSchema() });
    return listmonk(env, mail)(email, action);
  }

  // This is a private integration, never a generic mail or browser endpoint.
  router.post("/newsletter/website", async (req: AccountRequest, res: Response) => {
    const actor = req.accountability;
    if (!actor?.user || actor.share) return res.status(401).json({ code: "unauthorized" });
    if (!actor.role) return res.sendStatus(403);
    res.setHeader("Cache-Control", "private, no-store");
    const body = websiteSignup.safeParse(req.body);
    if (!req.is("application/json") || !body.success) return res.sendStatus(422);
    const { email } = body.data;
    try {
      const role = await database("directus_roles").where({ id: actor.role, name: "Frontend-Server" }).first("id");
      if (!role) return res.sendStatus(403);
      await syncWebsiteNewsletter(database, email, () => sync(email, body.data));
      // Do not disclose suppression, membership or a subscriber UUID to Nuxt.
      return res.json({ success: true });
    } catch (error) {
      const failure = error instanceof NewsletterFailure ? error : new NewsletterFailure("local", "application");
      if (failure.status === 429) return res.sendStatus(429);
      extensionLog(logger, "error", "directus.newsletter.sync_failed", {
        resource: "website." + failure.reason,
        failureKind: failure.kind,
        outcome: "failed",
      });
      return res.sendStatus(failure.kind === "validation" ? 422 : failure.kind === "configuration" ? 503 : 502);
    }
  });

  async function handle(req: AccountRequest, res: Response, mode: "status" | "manage" | "legacy") {
    const user = req.accountability?.user;
    if (!user || req.accountability?.share) return res.status(401).json({ code: "unauthorized" });
    res.setHeader("Cache-Control", "private, no-store");
    let action: Action = mode === "legacy" ? "unsubscribe" : "status";
    if (mode === "manage") {
      const parsed = bodySchema.safeParse(req.body);
      if (!req.is("application/json") || !parsed.success) return res.status(400).json({ code: "invalid_action" });
      action = parsed.data.action;
    }
    const start = Date.now();
    try {
      const result = await syncAccountNewsletter(database, user, action, sync);
      // Older clients also expect their own historical CMS newsletter
      // records to be cleared. Never acknowledge withdrawal on local data alone.
      if (mode === "legacy") {
        await database("user_consent")
          .where({ user_id: user })
          .whereIn("consent_target", database("agreement_versions").select("id").where({ type: "newsletter" }))
          .delete();
      }
      if (action !== "status") {
        const refused = action !== "unsubscribe" && !result.confirmationRequested && result.state !== "subscribed";
        extensionLog(
          logger,
          refused ? "warn" : "info",
          refused ? "directus.newsletter.rejected" : "directus.newsletter.synced",
          {
            userId: user,
            resource: action,
            outcome: refused ? "rejected" : "success",
            durationMs: Date.now() - start,
          },
        );
      }
      return res.json(mode === "legacy" ? { success: true, manageDeliveryWithProvider: false } : result);
    } catch (error) {
      const failure = error instanceof NewsletterFailure ? error : new NewsletterFailure("local", "application");
      const rejected = failure.kind === "validation";
      const code = rejected
        ? failure.status!
        : failure.kind === "configuration"
          ? 503
          : failure.kind === "application"
            ? 500
            : failure.kind === "timeout"
              ? 504
              : 502;
      extensionLog(
        logger,
        rejected ? "warn" : "error",
        rejected ? "directus.newsletter.rejected" : "directus.newsletter.sync_failed",
        {
          userId: user,
          resource: action + "." + failure.reason,
          failureKind: failure.kind,
          status: failure.status ?? code,
          outcome: rejected ? "rejected" : "failed",
          durationMs: Date.now() - start,
        },
      );
      if (code === 429) res.setHeader("Retry-After", String(maxWindow));
      return res.status(code).json({ code: code === 429 ? "newsletter_rate_limited" : "newsletter_unavailable" });
    }
  }
  router.get("/newsletter", (req, res) => handle(req, res, "status"));
  router.post("/newsletter", (req, res) => handle(req, res, "manage"));
  router.delete("/newsletter/optout", (req, res) => handle(req, res, "legacy"));
}
