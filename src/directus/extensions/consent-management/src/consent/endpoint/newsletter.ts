import { randomUUID } from "node:crypto";
import type { Accountability, ApiExtensionContext } from "@directus/types";
import type { Request, Response, Router } from "express";
import { z } from "zod";
import { RATE_LIMIT_CONFIG } from "../../../../../../frontend/server/utils/rateLimitConfig.ts";
import { extensionLog } from "../../../../shared/securityLogger.ts";
import type { NewsletterAction, NewsletterStatus } from "../newsletter.ts";
import { listmonk, NewsletterFailure } from "./listmonk.ts";

type Context = Pick<ApiExtensionContext, "database" | "env" | "logger">;
type Action = NewsletterAction | "status";
type AccountRequest = Request & { accountability?: Accountability };
const windows = ["newsletter-status", "newsletter-manage", "newsletter-confirmation"];
const maxWindow = Math.max(...windows.map((key) => RATE_LIMIT_CONFIG[key]!.windowSeconds));
const bodySchema = z.strictObject({ action: z.enum(["subscribe", "resend", "unsubscribe"]) });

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
    const clock = (await trx.raw("SELECT clock_timestamp() AS now")) as { rows: { now: Date }[] };
    const now = clock.rows[0]!.now;
    const table = "newsletter_requests";
    for (const limit of limits) {
      const preset = RATE_LIMIT_CONFIG[limit]!;
      const subject = limit + ":" + user;
      const row = await trx(table)
        .where({ subject })
        .where("created_at", ">=", new Date(now.getTime() - preset.windowSeconds * 1000))
        .count({ count: "id" })
        .first();
      if (Number(row?.count ?? 0) >= preset.max) throw new NewsletterFailure("rate_limit", "validation", 429);
      await trx(table).insert({ id: randomUUID(), subject, created_at: now });
    }
    // Keep the rate-limit debit even if the provider fails. Do not hold
    // locks on other accounts' expired reservations during network I/O.
    const result = await Promise.resolve()
      .then(() => sync(email.data, action))
      .then(
        (value) => ({ value }),
        (error: unknown) => ({ error }),
      );
    await trx(table)
      .where("created_at", "<", new Date(now.getTime() - maxWindow * 1000))
      .delete();
    return result;
  });
  if ("error" in outcome) throw outcome.error;
  return outcome.value;
}

export function registerNewsletter(router: Router, { database, env, logger }: Context) {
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
      const result = await syncAccountNewsletter(database, user, action, (email, operation) =>
        listmonk(env)(email, operation),
      );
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
