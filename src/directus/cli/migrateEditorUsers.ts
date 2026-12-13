import { createField, updateField } from "@directus/sdk";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { z } from "zod";
import createDirectusClient from "./tasks/shared/createDirectusClient.ts";
import readYamlFile from "./tasks/shared/readYamlFile.ts";

const pool = new pg.Pool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_DATABASE,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  connectionTimeoutMillis: 10_000,
});
try {
  const { rows } = await pool.query<{ column_name: string }>(
    "SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'editors'",
  );
  const columns = new Set(rows.map(({ column_name }) => column_name));
  if (columns.has("email")) {
    // Stage both the column and Directus metadata from YAML before the snapshot drops the old field.
    const field = readYamlFile(
      fileURLToPath(new URL("../schema/fields/editors/user_id.yaml", import.meta.url)),
      z.object({
        field: z.literal("user_id"),
        type: z.literal("uuid"),
        meta: z.object({ interface: z.string(), special: z.string().array() }).passthrough(),
        schema: z.object({ is_nullable: z.literal(true), is_indexed: z.boolean() }),
      }),
    );
    const directus = createDirectusClient<{ editors: { id: string; user_id: string | null }[] }>();
    if (!columns.has("user_id")) await directus.request(createField("editors", field));
    else await directus.request(updateField("editors", "user_id", { meta: field.meta }));
    const { rowCount } = await pool.query(`
      UPDATE editors AS editor
      SET user_id = member.id
      FROM directus_users AS member
      WHERE editor.user_id IS NULL AND lower(trim(editor.email)) = lower(member.email)
        AND EXISTS (
          SELECT 1 FROM junction_directus_users_localteams AS membership
          WHERE membership.directus_users_id = member.id AND membership.localteam_id = editor.localteam_id
        )
        AND (
          SELECT count(*) FROM directus_users AS candidate
          WHERE lower(candidate.email) = lower(trim(editor.email))
        ) = 1
    `);
    // Preserve organisation and notes on unmatched legacy rows, without guessing at user links.
    console.info(`Linked ${rowCount ?? 0} legacy editor records to existing users.`);
  }
  if (columns.size > 0) {
    await pool.query(`
      UPDATE directus_revisions
      SET data = data::jsonb - 'email', delta = delta::jsonb - 'email'
      WHERE collection = 'editors' AND (data::jsonb ? 'email' OR delta::jsonb ? 'email')
    `);
  }
} finally {
  await pool.end();
}
