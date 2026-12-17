import pg from "pg";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** A data-only update. Never replay create flows, notify senders or rewrite revision history. */
export async function migrateFeedbackCategories(client: Pick<pg.Client, "query">) {
  const { rowCount } = await client.query(
    "UPDATE feedback SET type = 'localteam' WHERE type IN ('onboarding', 'localteam_join')",
  );
  return rowCount ?? 0;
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
    console.info(`Merged ${await migrateFeedbackCategories(client)} localteam feedback categories.`);
  } finally {
    await client.end();
  }
}
