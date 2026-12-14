import pg from "pg";
import clearDirectusCache from "./tasks/shared/clearDirectusCache.ts";
import { LEGACY_ORGANISATION_TEAMS, legacyMembershipKeys } from "./shared/organisationTeamMigration.ts";

const JUNCTION = "junction_directus_users_organisation_teams";

const pool = new pg.Pool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_DATABASE,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  connectionTimeoutMillis: 10_000,
});

async function columns(client: pg.PoolClient, table: string) {
  const { rows } = await client.query<{ column_name: string }>(
    "SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1",
    [table],
  );
  return new Set(rows.map(({ column_name }) => column_name));
}

async function addMembers(client: pg.PoolClient, teamId: string, userIds: readonly (string | null)[]) {
  let added = 0;
  for (const userId of new Set(userIds.filter((id): id is string => Boolean(id)))) {
    const { rowCount } = await client.query(
      `INSERT INTO ${JUNCTION} (directus_users_id, organisation_teams_id)
       SELECT $1, $2 WHERE NOT EXISTS (
         SELECT 1 FROM ${JUNCTION} WHERE directus_users_id = $1 AND organisation_teams_id = $2
       )`,
      [userId, teamId],
    );
    added += rowCount ?? 0;
  }
  return added;
}

let changed = false;
const client = await pool.connect();
try {
  const teamColumns = await columns(client, "organisation_teams");
  if (!teamColumns.has("category") || (await columns(client, JUNCTION)).size === 0) {
    console.info("Organisation Teams migration skipped: the Teams schema has not been imported yet.");
  } else {
    await client.query("BEGIN");
    type Team = { id: string; head: string | null; deputy: string | null };
    const findTeam = async (key: string) =>
      (await client.query<Team>("SELECT id, head, deputy FROM organisation_teams WHERE team_key = $1", [key])).rows[0];

    const acceptsJobsColumn = teamColumns.has("accepts_jobs");
    for (const { legacy, key, category, label, acceptsJobs } of LEGACY_ORGANISATION_TEAMS) {
      const source = await findTeam(legacy);
      if (!source) continue;
      const target = await findTeam(key);
      if (!target) {
        await client.query("UPDATE organisation_teams SET team_key = $2, category = $3, label = $4 WHERE id = $1", [
          source.id,
          key,
          category,
          label,
        ]);
        if (acceptsJobsColumn)
          await client.query("UPDATE organisation_teams SET accepts_jobs = $2 WHERE id = $1", [source.id, acceptsJobs]);
        console.info(`Renamed organisation Team ${legacy} to ${key}.`);
      } else {
        // Leaders of a merged Team become ordinary members unless they already lead the target.
        const { rows } = await client.query<{ directus_users_id: string | null }>(
          `SELECT directus_users_id FROM ${JUNCTION} WHERE organisation_teams_id = $1`,
          [source.id],
        );
        const targetLeaders = new Set([target.head, target.deputy]);
        await addMembers(
          client,
          target.id,
          [source.head, source.deputy, ...rows.map((row) => row.directus_users_id)].filter(
            (id) => !targetLeaders.has(id),
          ),
        );
        await client.query(`DELETE FROM ${JUNCTION} WHERE organisation_teams_id = $1`, [source.id]);
        await client.query("DELETE FROM organisation_teams WHERE id = $1", [source.id]);
        console.info(`Merged organisation Team ${legacy} into ${key}.`);
      }
      changed = true;
    }

    if ((await columns(client, "directus_users")).has("slk_team")) {
      const { rows } = await client.query<{ id: string; slk_team: unknown }>(
        "SELECT id, slk_team FROM directus_users WHERE slk_team IS NOT NULL",
      );
      let memberships = 0;
      for (const user of rows) {
        for (const key of legacyMembershipKeys(user.slk_team)) {
          const team = await findTeam(key);
          if (team) memberships += await addMembers(client, team.id, [user.id]);
          else console.warn(`No organisation Team ${key} exists; skipped one legacy membership.`);
        }
        // Clear the migrated value so later imports never restore a membership an editor removed.
        await client.query("UPDATE directus_users SET slk_team = NULL WHERE id = $1", [user.id]);
      }
      if (rows.length) {
        console.info(`Migrated ${memberships} legacy Team memberships from ${rows.length} users.`);
        changed = true;
      }
    }
    await client.query("COMMIT");
  }
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  throw error;
} finally {
  client.release();
  await pool.end();
}
if (changed) await clearDirectusCache();
