import { createHash } from "node:crypto";
import type { Accountability, ApiExtensionContext } from "@directus/types";

type Database = ApiExtensionContext["database"];
export const requiredTypes = ["terms_of_service", "data_protection"] as const;
export type DocumentType = (typeof requiredTypes)[number];
export type Agreement = {
  id: string;
  type: DocumentType;
  version: string;
  language: string | null;
  legal_text: string;
  accepted: boolean;
};

export function agreementHash(text: string) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export class ConfigurationError extends Error {
  override name = "DirectusError";
  code = "CONSENT_CONFIGURATION_ERROR";
  status = 503;
}

export class AgreementRequired extends Error {
  override name = "DirectusError";
  code = "CONSENT_NOT_ACCEPTED";
  status = 403;
}

// One snapshot per decision. EXISTS also handles duplicate historical receipts.
// Ordinary requests never download the document text.
export async function currentAgreements(db: Database, user: string, detail: true): Promise<Agreement[]>;
export async function currentAgreements(
  db: Database,
  user: string,
  detail?: false,
): Promise<Pick<Agreement, "id" | "type" | "accepted">[]>;
export async function currentAgreements(db: Database, user: string, detail = false) {
  const versions: (Agreement & { populated: boolean })[] = await db("agreement_versions as v")
    .whereExists(
      db("directus_extensions as part")
        .join("directus_extensions as bundle", "part.bundle", "bundle.id")
        .where({ "bundle.folder": "consent-management", "bundle.enabled": true, "part.enabled": true })
        .whereIn("part.folder", ["hook-consent-check", "module-consent", "endpoint-consent"])
        .select("bundle.id")
        .groupBy("bundle.id")
        .havingRaw("count(distinct part.folder) = 3"),
    )
    .where("v.isCurrentVersion", true)
    .whereIn("v.type", [...requiredTypes])
    .select(
      "v.id",
      "v.type",
      ...(detail ? ["v.version", "v.language", "v.legal_text"] : []),
      db.raw("coalesce(length(trim(v.legal_text)), 0) > 0 AS populated"),
      db.raw("EXISTS (SELECT 1 FROM user_consent c WHERE c.user_id = ? AND c.consent_target = v.id) AS accepted", [
        user,
      ]),
    )
    .limit(3);
  if (versions.some((v) => !v.populated) || new Set(versions.map((v) => v.type)).size !== versions.length)
    throw new ConfigurationError("Invalid current agreements");
  return versions;
}

export async function assertAccess(db: Database, actor?: Accountability | null, personalToken = false) {
  // Public and API-only identities cannot enter Studio. Keep administrative
  // automation working, but gate Studio sessions and website editor logins.
  if (!actor?.user || !actor.app || (actor.admin && !actor.session && !personalToken)) return;
  if ((await currentAgreements(db, actor.user)).some((v) => !v.accepted))
    throw new AgreementRequired("Please confirm the current agreements.");
}
