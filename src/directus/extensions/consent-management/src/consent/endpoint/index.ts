import { consumeAccountQuota, maxWindow, pruneAccountQuotas } from "./quota.ts";
import { registerNewsletter } from "./newsletter.ts";
import { extensionDiagnostic } from "../../../../shared/securityLogger.ts";
import type { Request, Router } from "express";
import type { Accountability, ApiExtensionContext } from "@directus/types";
import { z } from "zod";
import { agreementHash, currentAgreements, ConfigurationError, requiredTypes } from "../agreements.ts";
import { renderReview } from "./review.ts";

interface ConsentRequest extends Request {
  accountability?: Accountability;
}

const receipt = z.strictObject({ id: z.uuid(), hash: z.string().regex(/^[a-f0-9]{64}$/) });
const confirmation = z
  .strictObject({
    account: z.uuid(),
    terms_of_service: receipt.optional(),
    data_protection: receipt.optional(),
  })
  .refine((value) => requiredTypes.some((type) => value[type]));

function registerConsent(
  router: Router,
  context: Pick<ApiExtensionContext, "services" | "getSchema" | "database" | "env" | "logger">,
) {
  const { database } = context;
  registerNewsletter(router, context);

  for (const path of ["/status", "/review"]) {
    router.get(path, async (req: ConsentRequest, res) => {
      const user = req.accountability?.user;
      if (!user || req.accountability?.share) return res.status(401).json({ error: "Unauthorized" });
      res.setHeader("Cache-Control", "private, no-store");
      try {
        if (path === "/review") {
          res.setHeader("Referrer-Policy", "no-referrer");
          res.setHeader(
            "Content-Security-Policy",
            "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
          );
          const versions = await currentAgreements(database, user, true).catch((error: unknown) => {
            if (error instanceof ConfigurationError) return null;
            throw error;
          });
          // Caddy replaces upstream 503 pages with the site-wide maintenance screen.
          return res
            .status(versions ? 200 : 409)
            .type("html")
            .send(await renderReview(database, user, versions, req.query.changed === "1"));
        }
        const versions = await currentAgreements(database, user, true);
        const documents = versions.map(({ id, type, version, language, legal_text, accepted }) => ({
          id,
          type,
          version,
          language,
          legal_text,
          accepted,
          hash: agreementHash(legal_text),
        }));
        return res.json({
          hasAccepted: documents.every((v) => v.accepted),
          terms: documents.find((v) => v.type === "terms_of_service") ?? null,
          privacy: documents.find((v) => v.type === "data_protection") ?? null,
        });
      } catch (error) {
        extensionDiagnostic("error", "app.consent-management.consent.endpoint.index.failed");
        return res.status(error instanceof ConfigurationError ? 503 : 500).json({ code: "agreement_unavailable" });
      }
    });
  }

  router.post("/accept", async (req: ConsentRequest, res) => {
    const user = req.accountability?.user;
    if (!user || req.accountability?.share) return res.status(401).json({ error: "Unauthorized" });
    const parsed = confirmation.safeParse(req.body);
    if (!req.is("application/json") || !parsed.success) return res.status(400).json({ code: "agreement_required" });
    const body = parsed.data;
    // The browser may have switched accounts in another tab since rendering.
    if (body.account !== user) return res.status(409).json({ code: "agreement_changed" });
    try {
      // Charge retries and stale versions before taking the agreement and account locks.
      const allowed = await database.transaction(async (trx) => {
        await trx.raw("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", ["slk-consent:" + user]);
        const accepted = await consumeAccountQuota(trx, user, ["consent-accept"]);
        if (accepted) await pruneAccountQuotas(trx);
        return accepted;
      });
      if (!allowed) {
        res.setHeader("Retry-After", String(maxWindow));
        return res.status(429).json({ code: "consent_rate_limited" });
      }
      const result = await database.transaction(async (trx) => {
        await trx.raw("LOCK TABLE agreement_versions IN SHARE MODE");
        const account = await trx("directus_users").where({ id: user, status: "active" }).forUpdate().first("id");
        if (!account) return "inactive";
        const versions = await currentAgreements(trx, user, true);
        for (const type of requiredTypes) {
          const version = versions.find((v) => v.type === type);
          const sent = body[type];
          if (
            sent
              ? !version || version.id !== sent.id || agreementHash(version.legal_text) !== sent.hash
              : version && !version.accepted
          )
            return "stale";
        }
        const entries = versions
          .filter((v) => !v.accepted)
          .map((v) => ({
            user_id: user,
            consent_target: v.id,
            date_created: trx.fn.now(),
            accepted_language: v.language || "de-DE",
            accepted_text_hash: agreementHash(v.legal_text),
          }));
        if (!entries.length) return "accepted";
        await trx("user_consent").insert(entries);
        return "created";
      });
      if (result === "stale") return res.status(409).json({ code: "agreement_changed" });
      if (result === "inactive") return res.status(401).json({ error: "Unauthorized" });
      return res.status(result === "created" ? 201 : 200).json({ success: true });
    } catch {
      extensionDiagnostic("error", "app.consent-management.consent.endpoint.index.failed");
      return res.status(500).json({ error: "Internal server error" });
    }
  });
}

export default { id: "consent", handler: registerConsent };
