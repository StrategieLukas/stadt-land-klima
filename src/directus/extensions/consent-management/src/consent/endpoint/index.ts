import { consumeAccountQuota, maxWindow, pruneAccountQuotas } from "./quota.ts";
import { registerNewsletter } from "./newsletter.ts";
import { createHash } from "node:crypto";
import { extensionDiagnostic } from "../../../../shared/securityLogger.ts";
import type { Request, Router } from "express";
import type { Accountability, SchemaOverview, ApiExtensionContext } from "@directus/types";

interface ConsentRequest extends Request {
  accountability?: Accountability;
  schema?: SchemaOverview;
}

type AgreementVersion = {
  id: string;
  type: "terms_of_service" | "data_protection" | "newsletter";
  version: string;
  language: string | null;
  legal_text: string;
};

function agreementHash(text: string) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function registerConsent(
  router: Router,
  context: Pick<ApiExtensionContext, "services" | "getSchema" | "database" | "env" | "logger">,
) {
  const { services, getSchema, database } = context;
  const { ItemsService } = services;
  registerNewsletter(router, context);

  router.get("/status", async (req: ConsentRequest, res) => {
    const user = req.accountability?.user;
    if (!user || req.accountability?.share) return res.status(401).json({ error: "Unauthorized" });

    try {
      const schema = req.schema ?? (await getSchema());
      const versions = (await new ItemsService("agreement_versions", { accountability: null, schema }).readByQuery({
        filter: { isCurrentVersion: { _eq: true }, type: { _in: ["terms_of_service", "data_protection"] } },
        fields: ["id", "type", "version", "language", "legal_text"],
        limit: 3,
      })) as AgreementVersion[];
      const termsVersions = versions.filter(({ type }) => type === "terms_of_service");
      const privacyVersions = versions.filter(({ type }) => type === "data_protection");
      const [terms] = termsVersions;
      if (termsVersions.length !== 1 || privacyVersions.length > 1 || !terms?.legal_text)
        return res.status(503).json({ code: "agreement_unavailable" });
      const accepted = await new ItemsService("user_consent", { accountability: null, schema }).readByQuery({
        filter: { user_id: { _eq: user }, consent_target: { _eq: terms.id } },
        fields: ["id"],
        limit: 1,
      });
      return res.json({
        hasAccepted: accepted.length > 0,
        terms: { ...terms, hash: agreementHash(terms.legal_text) },
        privacy: privacyVersions[0] ?? null,
      });
    } catch {
      extensionDiagnostic("error", "app.consent-management.consent.endpoint.index.failed");
      return res.status(500).json({ error: "Internal server error" });
    }
  });

  router.post("/accept", async (req: ConsentRequest, res) => {
    const user = req.accountability?.user;
    if (!user || req.accountability?.share) return res.status(401).json({ error: "Unauthorized" });
    const body = req.body as { termsId?: unknown; termsHash?: unknown } | null;
    if (
      typeof body?.termsId !== "string" ||
      !/^[a-f0-9-]{36}$/i.test(body.termsId) ||
      typeof body.termsHash !== "string" ||
      !/^[a-f0-9]{64}$/.test(body.termsHash)
    )
      return res.status(400).json({ code: "agreement_required" });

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
        const versions: AgreementVersion[] = await trx("agreement_versions")
          .where({ type: "terms_of_service", isCurrentVersion: true })
          .select("id", "legal_text", "language")
          .limit(2);
        const [terms] = versions;
        if (
          versions.length !== 1 ||
          !terms?.legal_text ||
          terms.id !== body.termsId ||
          agreementHash(terms.legal_text) !== body.termsHash
        )
          return "stale";

        const account = await trx("directus_users").where({ id: user, status: "active" }).forUpdate().first("id");
        if (!account) return "inactive";

        const existing = await trx("user_consent").where({ user_id: user, consent_target: terms.id }).first("id");
        if (existing) return "accepted";

        await trx("user_consent").insert({
          user_id: user,
          consent_target: terms.id,
          date_created: trx.fn.now(),
          accepted_language: terms.language || "de-DE",
          accepted_text_hash: body.termsHash,
        });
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
