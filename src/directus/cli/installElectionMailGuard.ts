import pg from "pg";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** Directus YAML defines the column. PostgreSQL retains first publication across bulk updates and restores. */
export async function installElectionMailGuard(client: Pick<pg.Client, "query">, schemaName = "public") {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(schemaName)) throw new Error("Invalid election schema");
  await client.query("BEGIN");
  try {
    await client.query(`
      SET LOCAL search_path TO ${pg.escapeIdentifier(schemaName)};
      LOCK TABLE elections IN SHARE ROW EXCLUSIVE MODE;
      DROP TRIGGER IF EXISTS slk_election_publication ON elections;

      -- Older elections may already have been hidden again. A completion also requires a public election.
      UPDATE elections e SET has_been_public = TRUE
      WHERE NOT e.has_been_public AND (
        e.is_public IS TRUE OR e.wahlcheck_completion_count > 0 OR EXISTS (
          SELECT 1 FROM directus_revisions r
          WHERE r.collection = 'elections' AND r.item = e.id::text
            AND (r.data->>'is_public' = 'true' OR r.delta->>'is_public' = 'true')
        )
      );

      CREATE OR REPLACE FUNCTION slk_election_publication() RETURNS trigger
      LANGUAGE plpgsql SET search_path = pg_catalog AS $guard$
      BEGIN
        NEW.has_been_public := NEW.is_public IS TRUE;
        IF TG_OP = 'UPDATE' THEN
          NEW.has_been_public := NEW.has_been_public OR OLD.has_been_public OR OLD.is_public IS TRUE;
        END IF;
        RETURN NEW;
      END;
      $guard$;
      REVOKE ALL ON FUNCTION slk_election_publication() FROM PUBLIC;
      CREATE TRIGGER slk_election_publication
        BEFORE INSERT OR UPDATE OF is_public, has_been_public ON elections
        FOR EACH ROW EXECUTE FUNCTION slk_election_publication();
    `);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const client = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 5432),
    database: process.env.DB_DATABASE,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    connectionTimeoutMillis: 10_000,
  });
  await client.connect();
  try {
    await installElectionMailGuard(client);
  } finally {
    await client.end();
  }
}
