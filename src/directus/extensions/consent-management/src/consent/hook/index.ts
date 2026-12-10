import type { RegisterFunctions, HookExtensionContext, SchemaOverview } from "@directus/types";

// ─── Types ────────────────────────────────────────────────────────────────────

interface DirectusRole {
  id: string;
  name: string;
}

// ─── Error ────────────────────────────────────────────────────────────────────

class ConsentNotAcceptedError extends Error {
  override name = "DirectusError";
  code = "CONSENT_NOT_ACCEPTED";
  status = 400;

  constructor() {
    super("Bitte akzeptiere die aktuellen AGB im Consent Management Modul, um Beiträge zu bearbeiten.");
  }
}

class ConsentConfigurationError extends Error {
  override name = "DirectusError";
  code = "CONSENT_CONFIGURATION_ERROR";
  status = 500;

  constructor() {
    super("Die aktuellen AGB sind nicht eindeutig konfiguriert. Bitte prüfe die veröffentlichten Vereinbarungen.");
  }
}

// ─── Collections that must always be readable regardless of consent status ───
//
// Using a Set instead of an array makes the lookup O(1). Add any collection
// that the consent flow itself needs to read (e.g. the module's own tables).

const CONSENT_COLLECTIONS = new Set(["user_consent", "agreement_versions"]);

// Role names whose members are exempt from the consent gate. Keep in sync with
// your Directus role configuration.
const EXEMPT_ROLE_NAMES = [
  "Administrator",
  "Frontend",
  "Frontend-Public",
  "Frontend-Server",
  "Frontend-Preview",
  "frontend",
] as const;

// ─── Hook ─────────────────────────────────────────────────────────────────────

export default ({ filter }: Pick<RegisterFunctions, "filter">, { services, getSchema }: HookExtensionContext) => {
  const { ItemsService } = services;

  // ── Helpers ────────────────────────────────────────────────────────────────

  async function getIgnoredRoleIds(schema: SchemaOverview): Promise<Set<string>> {
    const rolesService = new ItemsService<DirectusRole>("directus_roles", {
      accountability: null,
      schema,
    });

    const roles = (await rolesService.readByQuery({
      fields: ["id"],
      filter: { name: { _in: [...EXEMPT_ROLE_NAMES] } },
    })) as DirectusRole[];

    return new Set(roles.map((r) => r.id));
  }

  async function userHasAcceptedTerms(userId: string | number, schema: SchemaOverview): Promise<boolean> {
    const versions = await new ItemsService("agreement_versions", { accountability: null, schema }).readByQuery({
      filter: { isCurrentVersion: { _eq: true }, type: { _eq: "terms_of_service" } },
      fields: ["id"],
      limit: 2,
    });
    if (versions.length !== 1) throw new ConsentConfigurationError();
    const consents = await new ItemsService("user_consent", { accountability: null, schema }).readByQuery({
      filter: { user_id: { _eq: userId }, consent_target: { _eq: versions[0]!.id } },
      fields: ["id"],
      limit: 1,
    });
    return consents.length > 0;
  }

  async function isUserRoleExempt(userId: string | number, schema: SchemaOverview): Promise<boolean> {
    const [ignoredRoleIds, usersService] = await Promise.all([
      getIgnoredRoleIds(schema),
      Promise.resolve(new ItemsService("directus_users", { accountability: null, schema })),
    ]);

    // readOne throws if the user doesn't exist, which is the correct behaviour —
    // a missing user should not silently pass the consent gate.
    const user = await usersService.readOne(userId as string, { fields: ["role"] });
    const roleId = user.role as string | undefined;

    return Boolean(roleId && ignoredRoleIds.has(roleId));
  }

  for (const event of ["items.create", "items.update", "items.delete"] as const) {
    filter(event, async (payload, meta, context) => {
      const { collection, keys } = meta as { collection: string; keys?: (string | number)[] };
      if (collection === "agreement_versions") {
        const input = payload as Record<string, unknown>;
        const publish = input.isCurrentVersion === true || input.isCurrentVersion === "true";
        const retire = input.isCurrentVersion === false || input.isCurrentVersion === "false";
        if (event === "items.create") {
          if (publish) return { ...input, released_at: new Date().toISOString() };
          return payload;
        }

        const ids = event === "items.delete" ? (payload as (string | number)[]) : keys;
        if (!Array.isArray(ids) || !ids.length) return payload;
        if ((publish || retire) && ids.length !== 1)
          throw Object.assign(new Error("Bitte veröffentliche oder archiviere jeweils eine Vereinbarung."), {
            name: "DirectusError",
            code: "AGREEMENT_SINGLE_RELEASE",
            status: 409,
          });
        const database = context.database;
        const released = await database("agreement_versions")
          .whereIn("id", ids)
          .andWhere(function () {
            this.where("isCurrentVersion", true)
              .orWhereNotNull("released_at")
              .orWhereIn("id", database("user_consent").select("consent_target"));
          })
          .first("id");

        if (
          released &&
          (event === "items.delete" ||
            ["type", "version", "legal_text", "language", "released_at"].some((key) => Object.hasOwn(input, key)))
        ) {
          throw Object.assign(new Error("Veröffentlichte Vereinbarungen sind unveränderlich."), {
            name: "DirectusError",
            code: "AGREEMENT_IMMUTABLE",
            status: 409,
          });
        }
        if (publish && !released) return { ...input, released_at: new Date().toISOString() };
        if (retire && released) {
          const version = await database("agreement_versions").where({ id: ids[0] }).first("released_at");
          if (!version?.released_at) return { ...input, released_at: new Date().toISOString() };
        }
        return payload;
      }

      if (CONSENT_COLLECTIONS.has(collection) || collection.startsWith("directus_")) return payload;
      const user = context.accountability?.user;
      if (!user || context.accountability?.admin) return payload;
      const schema = context.schema ?? (await getSchema());
      if (await isUserRoleExempt(user, schema)) return payload;
      if (!(await userHasAcceptedTerms(user, schema))) throw new ConsentNotAcceptedError();
      return payload;
    });
  }
};
