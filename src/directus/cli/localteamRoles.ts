import type pg from "pg";

// The legacy role inherited every policy from LokalteamMitglied. A different
// hierarchy or a direct role grant needs a human decision before retirement.
export async function inspectLocalteamRoles(db: pg.Client) {
  const { rows } = await db.query<{ id: string; name: string; parent: string | null }>(
    "SELECT id, name, parent FROM directus_roles WHERE name IN ('LokalteamAdmin', 'LokalteamMitglied')",
  );
  const legacy = rows.filter((role) => role.name === "LokalteamAdmin");
  const members = rows.filter((role) => role.name === "LokalteamMitglied");
  if (legacy.length > 1 || members.length > 1) throw new Error("Ambiguous local team roles.");
  const [admin] = legacy;
  if (!admin) return;
  const [member] = members;
  if (!member || admin.parent !== member.id || member.parent !== null)
    throw new Error("Unexpected local team role hierarchy. Review it before import.");
  const dependencies = await db.query(
    "SELECT 1 FROM directus_access WHERE role=$1 UNION ALL SELECT 1 FROM directus_roles WHERE parent=$1 LIMIT 1",
    [admin.id],
  );
  if (dependencies.rowCount)
    throw new Error("Review policies or child roles attached to LokalteamAdmin before import.");
  return { admin: admin.id, member: member.id };
}

// Run before the YAML importer removes the obsolete role. Role labels never
// determine membership, leadership, verification or personal policy links.
export async function consolidateLocalteamRoles(db: pg.Client) {
  await db.query("BEGIN");
  try {
    await db.query("LOCK TABLE directus_roles, directus_access, directus_users IN SHARE ROW EXCLUSIVE MODE");
    const roles = await inspectLocalteamRoles(db);
    let count = 0;
    if (roles) {
      const moved = await db.query("UPDATE directus_users SET role=$1 WHERE role=$2", [roles.member, roles.admin]);
      count = moved.rowCount ?? 0;
    }
    await db.query("COMMIT");
    return count;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  }
}

// Directus runs users.delete filters before starting its delete transaction.
// A BEFORE trigger runs inside that transaction, before the admin FK is cleared.
// Rollback therefore restores the original administrator, including on bulk deletes.
export async function installLocalteamSuccession(db: pg.Client) {
  await db.query(`
    CREATE OR REPLACE FUNCTION slk_succeed_localteam_admin() RETURNS trigger
    LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
    DECLARE team uuid; successor uuid;
    BEGIN
      SELECT id INTO team FROM localteams WHERE admin_id = OLD.id FOR UPDATE;
      IF NOT FOUND THEN RETURN OLD; END IF;

      SELECT account.id INTO successor
      FROM junction_directus_users_localteams AS membership
      JOIN directus_users AS account ON account.id = membership.directus_users_id
      JOIN directus_roles AS primary_role ON primary_role.id = account.role
      WHERE membership.localteam_id = team AND account.id <> OLD.id
        AND account.status = 'active'
        AND (primary_role.name = 'LokalteamMitglied' OR (
          primary_role.name = 'ErfolgsprojekteRedaktion' AND EXISTS (
            SELECT 1 FROM directus_access AS grant_link
            JOIN directus_policies AS policy ON policy.id = grant_link.policy
            WHERE grant_link."user" = account.id AND grant_link.role IS NULL
              AND policy.name = 'Lokalteam-Mitglied' AND NOT policy.admin_access
          )
        ))
      ORDER BY (
        SELECT max(activity."timestamp") FROM directus_activity AS activity
        WHERE activity."user" = account.id AND activity.action = 'login'
          AND activity.collection = 'directus_users'
      ) DESC NULLS LAST, account.id
      LIMIT 1 FOR UPDATE OF account, membership;

      UPDATE localteams SET admin_id = successor WHERE id = team;
      RETURN OLD;
    END $$;

    CREATE OR REPLACE TRIGGER slk_succeed_localteam_admin
      BEFORE DELETE ON directus_users FOR EACH ROW EXECUTE FUNCTION slk_succeed_localteam_admin();
  `);
}
