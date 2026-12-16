import { constants } from "node:fs";
import { copyFile, readFile, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { parse } from "yaml";
import { z } from "zod";

const root = dirname(fileURLToPath(import.meta.url));
const seed = [
  { slug: "energy", sort: 10, catalog: 10, report: 10, color: "#F39200", reportTitle: "EN - Energie" },
  { slug: "transport", sort: 20, catalog: 30, report: 60, color: "#16BAE7", reportTitle: "VK - Verkehr" },
  {
    slug: "agriculture",
    sort: 30,
    catalog: 20,
    report: 50,
    color: "#1EA64A",
    reportTitle: "LNE - Landwirtschaft, Natur und Ernährung",
  },
  {
    slug: "industry",
    sort: 40,
    catalog: 40,
    report: 30,
    color: "#6B4C9A",
    reportTitle: "IWK - Industrie, Wirtschaft & Konsum",
  },
  { slug: "buildings", sort: 50, catalog: 50, report: 20, color: "#E30613", reportTitle: "GW - Gebäude und Wärme" },
  {
    slug: "management",
    sort: 60,
    catalog: 60,
    report: 40,
    color: "#AFCA0B",
    reportTitle: "KV - Klimaschutz & Verwaltung",
  },
] as const;
const legacyAliases: Readonly<Record<string, string>> = {
  bh: "buildings",
  cpma: "management",
  ann: "agriculture",
  iec: "industry",
};
const collections = ["measures", "questions", "measure_questions_template"] as const;
const translation = z.object({ value: z.string() });

async function readTranslation(slug: string, field: string, locale: string) {
  const key = `measure_sectors.${slug}.${field}`;
  const source = await readFile(join(root, "..", "translations", locale, `${key}.${locale}.yaml`), "utf8");
  return translation.parse(parse(source)).value.trimEnd();
}

async function importIcon(
  db: pg.Client,
  source: string,
  uploadRoot: string,
  filename: string,
  folder: string,
  files: string[],
) {
  const asset = join(source, filename);
  const bytes = await readFile(asset);
  const id = randomUUID();
  const diskName = `${id}.svg`;
  const target = join(uploadRoot, diskName);
  await copyFile(asset, target, constants.COPYFILE_EXCL);
  files.push(target);
  await db.query(
    `INSERT INTO directus_files (id, storage, filename_disk, filename_download, title, type, filesize, folder)
     VALUES ($1, 'local', $2, $3, $3, 'image/svg+xml', $4, $5)`,
    [id, diskName, filename, bytes.length, folder],
  );
  return id;
}

export async function migrateMeasureSectors(db: pg.Client, source: string, uploadRoot: string) {
  const files: string[] = [];
  let committing = false;
  await db.query("BEGIN");
  try {
    await db.query(
      "LOCK TABLE sectors, measures, questions, measure_questions_template, municipality_scores IN SHARE ROW EXCLUSIVE MODE",
    );
    // The compatibility trigger is created last and commits with the data. A
    // repeated schema import must not restore cleared assignments or seed edits.
    const done = await db.query(
      "SELECT 1 FROM pg_trigger WHERE tgrelid = 'measures'::regclass AND tgname = 'slk_sector_slug_projection'",
    );
    if (done.rowCount) {
      await db.query("COMMIT");
      return false;
    }

    const known = [...seed.map(({ slug }) => slug), ...Object.keys(legacyAliases)];
    for (const name of collections) {
      const unmapped = await db.query(
        `SELECT count(*) FROM ${name} WHERE sector_id IS NULL AND nullif(sector, '') IS NOT NULL AND NOT (sector = ANY($1))`,
        [known],
      );
      if (Number(unmapped.rows[0]?.count) > 0)
        throw new Error(`Unmapped legacy sectors in ${name}: ${unmapped.rows[0]?.count}`);
    }

    const folder = (await db.query<{ id: string }>("SELECT id FROM directus_folders WHERE name = 'public'")).rows[0]
      ?.id;
    if (!folder) throw new Error("Missing required public asset folder");
    for (const { slug, sort, catalog, report, color, reportTitle } of seed) {
      const translations = await Promise.all(
        ["title", "description"].flatMap((field) =>
          ["de-DE", "en-GB", "it-IT"].map((locale) => readTranslation(slug, field, locale)),
        ),
      );
      const icon = await importIcon(db, source, uploadRoot, `icon_category_${slug}.svg`, folder, files);
      const dark = await importIcon(db, source, uploadRoot, `icon_category_${slug}-dark.svg`, folder, files);
      await db.query(
        `INSERT INTO sectors (id, slug, legacy_key, sort, catalog_sort, report_sort, color, report_title, icon, icon_dark,
                              title, title_en, title_it, description, description_en, description_it)
         VALUES ($1,$2,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [randomUUID(), slug, sort, catalog, report, color, reportTitle, icon, dark, ...translations],
      );
    }
    for (const name of collections) {
      await db.query(
        `UPDATE ${name} AS item SET sector_id = sector.id
         FROM sectors AS sector
         WHERE item.sector_id IS NULL AND sector.legacy_key = COALESCE($1::jsonb ->> item.sector, item.sector)`,
        [JSON.stringify(legacyAliases)],
      );
    }
    // Copy persisted results directly, including zero, NULL and decimal precision.
    // Calculate nothing here: historical publication, totals, dates and ranks stay intact.
    await db.query(`
      UPDATE municipality_scores AS score
      SET sector_scores = COALESCE((
        SELECT json_object_agg(sector.id, to_jsonb(score) -> ('score_' || sector.legacy_key))
        FROM sectors AS sector WHERE sector.legacy_key IS NOT NULL
      ), '{}'::json)
      WHERE score.sector_scores IS NULL
    `);

    // Legacy CMS API clients and published Vega definitions still use the slug.
    // The relation is authoritative. Legacy-only writes resolve through the same
    // collection before storing the projection.
    await db.query(`
      CREATE OR REPLACE FUNCTION slk_project_sector_slug() RETURNS trigger
      LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
      BEGIN
        IF (TG_OP = 'INSERT' AND NEW.sector_id IS NULL AND NEW.sector IS NOT NULL)
           OR (TG_OP = 'UPDATE' AND NEW.sector_id IS NOT DISTINCT FROM OLD.sector_id AND NEW.sector IS DISTINCT FROM OLD.sector) THEN
          NEW.sector_id := (SELECT id FROM sectors WHERE slug = nullif(NEW.sector, ''));
          IF NEW.sector_id IS NULL AND nullif(NEW.sector, '') IS NOT NULL THEN
            RAISE EXCEPTION 'Unknown sector slug' USING ERRCODE = '23503';
          END IF;
        END IF;
        NEW.sector := (SELECT slug FROM sectors WHERE id = NEW.sector_id);
        RETURN NEW;
      END $$;

      CREATE OR REPLACE FUNCTION slk_refresh_sector_slug() RETURNS trigger
      LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
      BEGIN
        UPDATE measures SET sector = NEW.slug WHERE sector_id = NEW.id;
        UPDATE questions SET sector = NEW.slug WHERE sector_id = NEW.id;
        UPDATE measure_questions_template SET sector = NEW.slug WHERE sector_id = NEW.id;
        RETURN NEW;
      END $$;

      CREATE TRIGGER slk_refresh_sector_slug AFTER UPDATE OF slug ON sectors FOR EACH ROW
      WHEN (OLD.slug IS DISTINCT FROM NEW.slug) EXECUTE FUNCTION slk_refresh_sector_slug();
    `);
    for (const name of collections) {
      await db.query(
        `CREATE TRIGGER slk_sector_slug_projection BEFORE INSERT OR UPDATE OF sector_id, sector ON ${name}
         FOR EACH ROW EXECUTE FUNCTION slk_project_sector_slug()`,
      );
    }
    committing = true;
    await db.query("COMMIT");
    return true;
  } catch (error) {
    await db.query("ROLLBACK");
    // Keep files if COMMIT may have reached PostgreSQL before a connection loss.
    if (!committing) await Promise.allSettled(files.map((file) => unlink(file)));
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
    connectionTimeoutMillis: 10_000,
  });
  await db.connect();
  try {
    const source = process.env.SLK_SECTOR_ICON_SOURCE || join(root, "sector-icons");
    const migrated = await migrateMeasureSectors(db, source, process.env.STORAGE_LOCAL_ROOT || "/directus/uploads");
    console.info(migrated ? "Measure sectors seeded and backfilled." : "Measure sectors already migrated.");
  } finally {
    await db.end();
  }
}
