import pg from "pg";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// Update the single historical instruction only. Preserve the surrounding editorial
// HTML, any later wording, other catalogues and all previously saved assessments.
export async function migratePackagingTaxNote(client: Pick<pg.Client, "query">) {
  const previous =
    "In Bayern ist die Erhebung der Verpackungssteuer von der Landesregierung Mitte 2025 verboten worden, d.h. alle Kommunen in Bayern erhalten hier zwingend Rot.";
  const replacement =
    "Wähle für Kommunen in Bayern „Nicht anwendbar“. Die Maßnahme ist dort von der Bewertung ausgeschlossen und fließt nicht in die Gesamtpunktzahl ein.";
  const { rowCount } = await client.query(
    `UPDATE measures AS m
        SET description_verification = replace(m.description_verification, $1, $2), date_updated = CURRENT_TIMESTAMP
       FROM measure_catalog AS c
      WHERE m.catalog_version = c.id AND c.name = 'v1.0' AND m.measure_id = 'IWK_11'
        AND strpos(m.description_verification, $1) > 0`,
    [previous, replacement],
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
    console.info(`Updated ${await migratePackagingTaxNote(client)} packaging tax verification notes.`);
  } finally {
    await client.end();
  }
}
