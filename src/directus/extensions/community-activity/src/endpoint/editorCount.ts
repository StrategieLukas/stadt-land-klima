import type { ApiExtensionContext } from "@directus/types";
import { consumeAccountQuota } from "../../../shared/accountQuota.ts";
import { RATE_LIMIT_CONFIG } from "../../../../../frontend/server/utils/rateLimitConfig.ts";

type Database = ApiExtensionContext["database"];
const limit = "dashboard-editor-count";
const table = "role_invitation_requests";

// The planning role can read users and dashboards, but cannot read policy
// assignments. Keep this one aggregate independent of all request parameters.
export async function canCountEditors(db: Database, user: string, role: string) {
  const account = await db("directus_users as u")
    .join("directus_roles as r", "r.id", "u.role")
    .join("directus_access as a", "a.role", "r.id")
    .join("directus_policies as p", "p.id", "a.policy")
    .join("directus_permissions as rule", "rule.policy", "p.id")
    .where({
      "u.id": user,
      "u.status": "active",
      "u.role": role,
      "r.name": "Planungsteam",
      "p.name": "Read-Everything",
      "p.admin_access": false,
      "p.enforce_tfa": false,
      "rule.action": "read",
      "rule.fields": "*",
    })
    .whereNull("a.user")
    .whereNull("p.ip_access")
    .whereIn("rule.collection", ["directus_users", "directus_dashboards"])
    .whereRaw("COALESCE(rule.permissions::jsonb, '{}'::jsonb) = '{}'::jsonb")
    .groupBy("u.id")
    .havingRaw("COUNT(DISTINCT rule.collection) = 2")
    .first("u.id");
  return !!account;
}

export async function countEditors(db: Database, user: string) {
  const allowed = await db.transaction(async (trx) => {
    await trx.raw("SELECT pg_advisory_xact_lock(hashtext(?), hashtext(?))", [limit, user]);
    await trx(table)
      .where({ subject: limit + ":" + user })
      .where(
        "created_at",
        "<",
        trx.raw("clock_timestamp() - ? * interval '1 second'", [RATE_LIMIT_CONFIG[limit]!.windowSeconds]),
      )
      .delete();
    return consumeAccountQuota(trx, user, [limit], table);
  });
  if (!allowed) return null;

  // Include inherited assignments. UNION also bounds recursion on a bad role
  // cycle. An account with both a role grant and a personal grant counts once.
  const result = (await db.raw(`
    WITH RECURSIVE assignments AS (
      SELECT a.role, a."user" FROM directus_access a
      JOIN directus_policies p ON p.id = a.policy
      WHERE p.name = 'Erfolgsprojekte-Redaktion'
    ), editor_roles AS (
      SELECT role FROM assignments WHERE role IS NOT NULL AND "user" IS NULL
      UNION
      SELECT r.id FROM directus_roles r JOIN editor_roles e ON r.parent = e.role
    )
    SELECT COUNT(*)::int AS total FROM directus_users u
    WHERE u.role IN (SELECT role FROM editor_roles)
       OR u.id IN (SELECT "user" FROM assignments WHERE role IS NULL AND "user" IS NOT NULL)
  `)) as { rows: { total: number }[] };
  return result.rows[0]!.total;
}
