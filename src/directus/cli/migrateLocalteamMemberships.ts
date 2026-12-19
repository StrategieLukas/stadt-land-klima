import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { inspectLocalteamRoles, consolidateLocalteamRoles, installLocalteamSuccession } from "./localteamRoles.ts";
import clearDirectusCache from "./tasks/shared/clearDirectusCache.ts";

const memberships = "junction_directus_users_localteams";

// Check legacy data before import:all changes any permissions. Never choose between
// teams, infer membership from a role or editor record, or guess a mail preference.
export async function preflightLocalteamMemberships(db: pg.Client) {
  const { rows } = await db.query<{ name: string }>(
    "SELECT table_name AS name FROM information_schema.tables WHERE table_schema=current_schema() AND table_name=ANY($1)",
    [[memberships, "localteams"]],
  );
  if (!rows.length) return; // Fresh installation.
  if (rows.length !== 2) throw new Error("Incomplete localteam schema. Check the existing tables before import.");

  const conflicts = await db.query<{ count: string }>(`
    SELECT count(*) FROM (
      SELECT person FROM (
        SELECT directus_users_id AS person, localteam_id AS team FROM ${memberships}
        UNION ALL
        SELECT admin_id, id FROM localteams
      ) assignments
      WHERE person IS NOT NULL AND team IS NOT NULL
      GROUP BY person HAVING count(DISTINCT team) > 1
    ) conflicting_users`);
  if (Number(conflicts.rows[0]?.count)) {
    throw new Error(
      `Multiple localteams for ${conflicts.rows[0]?.count} account(s). Reconcile memberships and admin_id before import.`,
    );
  }

  // Compare all stored attributes except the row ID, including receive_mail
  // where present. This also works on snapshots predating the mail column.
  const ambiguous = await db.query(`
    SELECT 1 FROM ${memberships} AS m
    WHERE directus_users_id IS NOT NULL AND localteam_id IS NOT NULL
    GROUP BY directus_users_id, localteam_id
    HAVING count(DISTINCT (to_jsonb(m) - 'id')) > 1 LIMIT 1`);
  if (ambiguous.rowCount)
    throw new Error("Conflicting localteam membership data. Review duplicate rows and mail preferences before import.");
}

export async function migrateLocalteamMemberships(db: pg.Client) {
  await db.query("BEGIN");
  try {
    await db.query(`LOCK TABLE localteams, ${memberships} IN SHARE ROW EXCLUSIVE MODE`);
    await preflightLocalteamMemberships(db);
    const duplicates = await db.query(`
      DELETE FROM ${memberships} AS duplicate USING ${memberships} AS original
      WHERE duplicate.directus_users_id = original.directus_users_id
        AND duplicate.localteam_id = original.localteam_id AND duplicate.id > original.id`);

    // SET NULL on either foreign key can leave an inactive row. A plain unique
    // field in the Directus snapshot would prevent a user joining again.
    await db.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS slk_one_localteam_per_user
        ON ${memberships} (directus_users_id)
        WHERE directus_users_id IS NOT NULL AND localteam_id IS NOT NULL;

      CREATE OR REPLACE FUNCTION slk_check_localteam_assignment() RETURNS trigger
      LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
      DECLARE person uuid; team uuid; person_field text;
      BEGIN
        IF TG_TABLE_NAME = 'localteams' THEN
          person_field := 'admin_id';
          person := NEW.admin_id;
          team := NEW.id;
        ELSE
          person_field := 'directus_users_id';
          person := NEW.directus_users_id;
          team := NEW.localteam_id;
          IF TG_OP = 'UPDATE' AND (OLD.directus_users_id, OLD.localteam_id) IS DISTINCT FROM (person, team) THEN
            NEW.receive_mail := false;
          END IF;
        END IF;
        IF person IS NULL OR team IS NULL THEN RETURN NEW; END IF;

        -- Both write paths lock the same account before reading the other
        -- table. Registration can still create an admin before their link.
        PERFORM 1 FROM directus_users WHERE id = person FOR NO KEY UPDATE;
        IF (TG_TABLE_NAME = 'localteams' AND EXISTS (
              SELECT 1 FROM ${memberships} WHERE directus_users_id = person AND localteam_id <> team
            )) OR (TG_TABLE_NAME = '${memberships}' AND EXISTS (
              SELECT 1 FROM localteams WHERE admin_id = person AND id <> team
            )) THEN
          -- Directus maps a unique violation with the field in DETAIL to
          -- RECORD_NOT_UNIQUE (HTTP 400). Do not expose the other team's ID.
          RAISE unique_violation USING
            MESSAGE = 'This account already belongs to another localteam',
            TABLE = TG_TABLE_NAME, COLUMN = person_field,
            DETAIL = format('Key (%s) is already assigned to another localteam.', person_field);
        END IF;
        RETURN NEW;
      END $$;

      CREATE OR REPLACE TRIGGER slk_check_team_admin BEFORE INSERT OR UPDATE OF admin_id, id ON localteams
        FOR EACH ROW EXECUTE FUNCTION slk_check_localteam_assignment();
      CREATE OR REPLACE TRIGGER slk_check_team_member BEFORE INSERT OR UPDATE OF localteam_id, directus_users_id ON ${memberships}
        FOR EACH ROW EXECUTE FUNCTION slk_check_localteam_assignment();
    `);
    await db.query("COMMIT");
    return duplicates.rowCount ?? 0;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const db = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 5432),
    database: process.env.DB_DATABASE,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    connectionTimeoutMillis: 10000,
  });
  await db.connect();
  try {
    if (process.argv[2] === "--preflight") {
      await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      await preflightLocalteamMemberships(db);
      await inspectLocalteamRoles(db);
      await db.query("COMMIT");
    } else if (process.argv[2] === "--consolidate-roles") {
      const moved = await consolidateLocalteamRoles(db);
      if (moved) await clearDirectusCache();
      console.info(`Moved ${moved} account(s) to the shared local team role.`);
    } else {
      const removed = await migrateLocalteamMemberships(db);
      await installLocalteamSuccession(db);
      if (removed) await clearDirectusCache();
      console.info(`Verified optional localteam membership. Removed ${removed} identical duplicate(s).`);
    }
  } finally {
    await db.end();
  }
}
