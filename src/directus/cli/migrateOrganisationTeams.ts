import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { z } from "zod";
import { LEGACY_TEAM_KEY_ALIASES, ORGANISATION_TEAM_KEY } from "../../frontend/shared/organisationTeamKeys.ts";
import clearDirectusCache from "./tasks/shared/clearDirectusCache.ts";
import { legacyMembershipKeys, organisationTeamSeeds } from "./shared/organisationTeamMigration.ts";

const members = "junction_directus_users_organisation_teams";
const jobs = "job_offers_organisation_teams";
type Team = {
  id: string;
  team_key: string;
  label: string;
  head: string | null;
  deputy: string | null;
  email: string | null;
  description: string | null;
  tasks: unknown;
  contacts: unknown;
};

function mergeList(a: unknown, b: unknown) {
  if (a == null && b == null) return null;
  const items = new Map<string, unknown>();
  for (const list of [a, b]) {
    if (list == null) continue;
    if (!Array.isArray(list)) throw new Error("Unexpected organisation team list. Resolve it before import.");
    for (const value of list) items.set(JSON.stringify(value), value);
  }
  return [...items.values()];
}

function mergedTeam(source: Team, target: Team): Team {
  if (source.description && target.description && source.description !== target.description)
    throw new Error(
      `Conflicting description on ${source.team_key} and ${target.team_key}. Reconcile before importing.`,
    );

  const tasks = mergeList(target.tasks, source.tasks);
  let contacts = mergeList(target.contacts, source.contacts);
  if (source.email && target.email && source.email !== target.email) {
    if (source.team_key !== "kassenwart" || target.team_key !== "board")
      throw new Error(`Conflicting email on ${source.team_key} and ${target.team_key}. Reconcile before importing.`);

    // Both legacy teams have public addresses. Keep the board primary and preserve any existing contact label.
    const email = z.email().max(255);
    if (!email.safeParse(source.email).success || !email.safeParse(target.email).success)
      throw new Error("Invalid board or treasurer email. Reconcile before importing.");
    contacts ??= [];
    const existing = contacts.find(
      (contact): contact is Record<string, unknown> =>
        typeof contact === "object" &&
        contact !== null &&
        "type" in contact &&
        contact.type === "email" &&
        "value" in contact &&
        contact.value === source.email,
    );
    if (!existing) contacts.push({ type: "email", value: source.email, label: source.label });
    else if (!existing.label) existing.label = source.label;
  }
  if (contacts && contacts.length > 20)
    throw new Error("Merged team exceeds the 20 public contact limit. Reconcile before importing.");
  return {
    ...target,
    email: target.email || source.email,
    description: target.description || source.description,
    tasks,
    contacts,
  };
}

/** Simulate the same ordered merges on the old schema before any import can change access. */
export async function preflightOrganisationTeams(db: pg.Client) {
  const keys = new Set(organisationTeamSeeds().keys());
  const exists = await db.query(
    "SELECT to_regclass(format('%I.organisation_teams', current_schema())) IS NOT NULL AS present",
  );
  if (exists.rows[0].present) {
    // Older installations do not yet have all the target columns.
    const { rows } = await db.query<Team>("SELECT * FROM organisation_teams");
    const teams = new Map(rows.map((row) => [row.team_key, row]));
    for (const [legacy, key] of Object.entries(LEGACY_TEAM_KEY_ALIASES)) {
      const source = teams.get(legacy);
      if (!source) continue;
      const target = teams.get(key);
      teams.set(key, target ? mergedTeam(source, target) : { ...source, team_key: key });
      teams.delete(legacy);
    }
    for (const key of teams.keys()) keys.add(key);
  }
  const legacy = await db.query(
    "SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='directus_users' AND column_name='slk_team'",
  );
  if (legacy.rowCount) {
    const { rows } = await db.query<{ slk_team: unknown }>(
      "SELECT slk_team FROM directus_users WHERE slk_team IS NOT NULL",
    );
    for (const row of rows)
      if (legacyMembershipKeys(row.slk_team).some((key) => !keys.has(key)))
        throw new Error("Unmapped legacy team assignment. Reconcile slk_team before importing.");
  }
}

async function mergeTeam(db: pg.Client, source: Team, target: Team) {
  const merged = mergedTeam(source, target);
  // The target keeps its identity and offices. Former officers remain ordinary members.
  await db.query("UPDATE organisation_teams SET email=$2, description=$3, tasks=$4, contacts=$5 WHERE id=$1", [
    target.id,
    merged.email,
    merged.description,
    merged.tasks == null ? null : JSON.stringify(merged.tasks),
    merged.contacts == null ? null : JSON.stringify(merged.contacts),
  ]);
  await db.query(
    `INSERT INTO ${members} (directus_users_id,organisation_teams_id)
       SELECT person, $1 FROM unnest($2::uuid[]) AS person
       WHERE person IS NOT NULL AND person IS DISTINCT FROM $3 AND person IS DISTINCT FROM $4
       ON CONFLICT DO NOTHING`,
    [target.id, [source.head, source.deputy], target.head, target.deputy],
  );
  for (const [table, field] of [
    [members, "directus_users_id"],
    [jobs, "job_offers_id"],
  ] as const) {
    await db.query(
      `INSERT INTO ${table} (${field}, organisation_teams_id)
      SELECT ${field}, $1 FROM ${table} WHERE organisation_teams_id=$2 AND ${field} IS NOT NULL
      ON CONFLICT DO NOTHING`,
      [target.id, source.id],
    );
    await db.query(`DELETE FROM ${table} WHERE organisation_teams_id=$1`, [source.id]);
  }
  await db.query("DELETE FROM organisation_teams WHERE id=$1", [source.id]);
}

/** Composite uniqueness and cross-table write rules cannot be expressed in the Directus snapshot.
 * Install them in the same transaction as the backfill, including on subsequent imports. */
async function installGuards(db: pg.Client) {
  const aliases = Object.keys(LEGACY_TEAM_KEY_ALIASES)
    .map((key) => pg.escapeLiteral(key))
    .join(", ");
  await db.query(`
    CREATE OR REPLACE FUNCTION slk_validate_team_key() RETURNS trigger
    LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
    BEGIN
      IF TG_OP='UPDATE' AND NEW.team_key IS DISTINCT FROM OLD.team_key THEN
        RAISE EXCEPTION 'Team keys cannot be changed' USING ERRCODE='23514';
      END IF;
      IF NEW.team_key !~ ${pg.escapeLiteral(ORGANISATION_TEAM_KEY.source)} OR NEW.team_key IN (${aliases}) THEN
        RAISE EXCEPTION 'Invalid or reserved team key' USING ERRCODE='23514';
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER slk_validate_team_key BEFORE INSERT OR UPDATE OF team_key ON organisation_teams
      FOR EACH ROW EXECUTE FUNCTION slk_validate_team_key();

    CREATE OR REPLACE FUNCTION slk_validate_team_job() RETURNS trigger
    LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
    BEGIN
      IF TG_OP='UPDATE' AND NEW.organisation_teams_id IS NOT DISTINCT FROM OLD.organisation_teams_id
         AND NEW.job_offers_id IS NOT DISTINCT FROM OLD.job_offers_id THEN RETURN NEW; END IF;
      IF NEW.job_offers_id IS NULL OR NOT EXISTS (
         SELECT 1 FROM organisation_teams WHERE id=NEW.organisation_teams_id AND accepts_jobs FOR SHARE
      ) THEN
        RAISE EXCEPTION 'Job links require a team accepting jobs' USING ERRCODE='23514';
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER slk_validate_team_job BEFORE INSERT OR UPDATE ON ${jobs}
      FOR EACH ROW EXECUTE FUNCTION slk_validate_team_job();
  `);
}

export async function migrateOrganisationTeams(db: pg.Client) {
  const seeds = organisationTeamSeeds();
  await db.query("BEGIN");
  try {
    await db.query(`
      LOCK TABLE organisation_teams, ${jobs}, ${members} IN SHARE ROW EXCLUSIVE MODE;
      DROP TRIGGER IF EXISTS slk_validate_team_key ON organisation_teams;
      DROP TRIGGER IF EXISTS slk_validate_team_job ON ${jobs};
    `);
    for (const [table, field, index] of [
      [members, "directus_users_id", "slk_team_user_pair"],
      [jobs, "job_offers_id", "slk_team_job_pair"],
    ] as const) {
      await db.query(`DELETE FROM ${table} a USING ${table} b WHERE a.id>b.id
        AND a.organisation_teams_id=b.organisation_teams_id AND a.${field}=b.${field};
        CREATE UNIQUE INDEX IF NOT EXISTS ${index} ON ${table} (organisation_teams_id, ${field})`);
    }
    const findTeam = async (key: string) =>
      (
        await db.query<Team>(
          "SELECT id, team_key, label, head, deputy, email, description, tasks, contacts FROM organisation_teams WHERE team_key=$1",
          [key],
        )
      ).rows[0];
    for (const [legacy, key] of Object.entries(LEGACY_TEAM_KEY_ALIASES)) {
      const source = await findTeam(legacy);
      if (!source) continue;
      const target = await findTeam(key);
      if (target) await mergeTeam(db, source, target);
      else {
        const seed = seeds.get(key)!;
        await db.query("UPDATE organisation_teams SET team_key=$2, category=$3, accepts_jobs=$4 WHERE id=$1", [
          source.id,
          key,
          seed.category,
          seed.accepts_jobs,
        ]);
      }
    }
    for (const seed of seeds.values()) {
      await db.query(
        `INSERT INTO organisation_teams (id, team_key, label, sort, category, status, accepts_jobs)
        VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6) ON CONFLICT (team_key) DO NOTHING`,
        [seed.team_key, seed.label, seed.sort, seed.category, seed.status, seed.accepts_jobs],
      );
    }
    const legacy = await db.query(
      "SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='directus_users' AND column_name='slk_team'",
    );
    if (legacy.rowCount) {
      const users = await db.query<{ id: string; slk_team: unknown }>(
        "SELECT id, slk_team FROM directus_users WHERE slk_team IS NOT NULL FOR UPDATE",
      );
      for (const user of users.rows) {
        const keys = legacyMembershipKeys(user.slk_team);
        await db.query(
          `INSERT INTO ${members} (directus_users_id, organisation_teams_id)
          SELECT $1,id FROM organisation_teams WHERE team_key=ANY($2::text[]) ON CONFLICT DO NOTHING`,
          [user.id, keys],
        );
        const verified = await db.query(
          `SELECT t.team_key FROM ${members} m JOIN organisation_teams t ON t.id=m.organisation_teams_id
          WHERE m.directus_users_id=$1 AND t.team_key=ANY($2::text[])`,
          [user.id, keys],
        );
        if (verified.rowCount !== keys.length)
          throw new Error(`Unmapped team assignment for user ${user.id}. Reconcile slk_team before importing.`);
        await db.query("UPDATE directus_users SET slk_team=NULL WHERE id=$1", [user.id]);
      }
    }
    await installGuards(db);
    await db.query("COMMIT");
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
      await preflightOrganisationTeams(db);
      await db.query("COMMIT");
    } else {
      await migrateOrganisationTeams(db);
      await clearDirectusCache();
      console.info("Organisation teams and membership links verified.");
    }
  } finally {
    await db.end();
  }
}
