import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import pg from "pg";
import { migrateMeasureSectors } from "../migrateMeasureSectors.ts";

const connectionString = process.env.SLK_SECTOR_TEST_DATABASE_URL;

test(
  "sector migration preserves production-shaped references and score values in PostgreSQL",
  { skip: !connectionString },
  async () => {
    const db = new pg.Client({ connectionString });
    const uploads = await mkdtemp(join(tmpdir(), "slk-sector-assets-"));
    const source = fileURLToPath(new URL("../../../frontend/public/icons", import.meta.url));
    const schema = pg.escapeIdentifier(`sector_fixture_${randomUUID().replaceAll("-", "")}`);
    await db.connect();
    try {
      await db.query(`CREATE SCHEMA ${schema}; SET search_path TO ${schema}, pg_catalog`);
      await db.query(`
      CREATE TABLE directus_folders (id uuid PRIMARY KEY, name text);
      INSERT INTO directus_folders VALUES (gen_random_uuid(), 'public');
      CREATE TABLE directus_files (
        id uuid PRIMARY KEY, storage text, filename_disk text, filename_download text, title text,
        type text, filesize integer, folder uuid REFERENCES directus_folders
      );
      CREATE TABLE sectors (
        id uuid PRIMARY KEY, slug text UNIQUE, legacy_key text UNIQUE, sort integer,
        catalog_sort integer, report_sort integer, color text, report_title text,
        icon uuid REFERENCES directus_files, icon_dark uuid REFERENCES directus_files,
        title text, title_en text, title_it text, description text, description_en text, description_it text
      );
      CREATE TABLE measures (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), measure_id text, catalog_version text,
        sector text, sector_id uuid REFERENCES sectors, weight numeric, date_updated timestamptz
      );
      CREATE TABLE questions (id serial PRIMARY KEY, sector text, sector_id uuid REFERENCES sectors);
      CREATE TABLE measure_questions_template (id serial PRIMARY KEY, sector text, sector_id uuid REFERENCES sectors);
      CREATE TABLE municipality_scores (
        id serial PRIMARY KEY, catalog_version text, published boolean, rank integer, date_updated timestamptz,
        score_total numeric(10,5), score_points numeric(10,5), score_max numeric(10,5), percentage_rated numeric(10,5),
        score_energy numeric(10,5), score_buildings numeric(10,5), score_management numeric(10,5),
        score_industry numeric(10,5), score_transport numeric(10,5), score_agriculture numeric(10,5), sector_scores json
      );
      INSERT INTO measures (measure_id, catalog_version, sector, weight, date_updated) VALUES
        ('SAME', 'beta', 'energy', 3.25, '2026-01-01'), ('SAME', 'v1.0', 'transport', 0, '2026-01-02'),
        ('NULL', 'v1.0', NULL, 1, '2026-01-03'), ('OLD', 'v1.0', 'bh', 0.3, '2026-01-04'),
        ('UNKNOWN', 'v1.0', 'unmapped-sector', 2, '2026-01-05');
      INSERT INTO questions (sector) VALUES ('agriculture'), (NULL);
      INSERT INTO measure_questions_template (sector) VALUES ('management'), (NULL);
      INSERT INTO municipality_scores VALUES
        (1, 'beta', true, 3, '2026-01-03', 33.33333, 5, 15, 100, 33.33333, 0, NULL, 13.12345, 50, 0, NULL),
        (2, 'v1.0', false, 9, '2026-01-07', 1, 0, 0, 12.5, 0, 0, 0, 0, 25.55555, 0, NULL);
    `);
      await assert.rejects(migrateMeasureSectors(db, source, uploads), /Unmapped legacy sectors in measures: 1/);
      assert.deepEqual(await readdir(uploads), []);
      assert.deepEqual((await db.query("SELECT id FROM sectors")).rows, []);
      await db.query("DELETE FROM measures WHERE measure_id = 'UNKNOWN'");

      const measuresBefore = (
        await db.query("SELECT to_jsonb(measures) - 'sector_id' AS row FROM measures ORDER BY id")
      ).rows;
      const scoresBefore = (
        await db.query(
          "SELECT to_jsonb(municipality_scores) - 'sector_scores' AS row FROM municipality_scores ORDER BY id",
        )
      ).rows;
      assert.equal(await migrateMeasureSectors(db, source, uploads), true);
      assert.deepEqual(
        (await db.query("SELECT to_jsonb(measures) - 'sector_id' AS row FROM measures ORDER BY id")).rows,
        measuresBefore,
      );
      assert.deepEqual(
        (
          await db.query(
            "SELECT to_jsonb(municipality_scores) - 'sector_scores' AS row FROM municipality_scores ORDER BY id",
          )
        ).rows,
        scoresBefore,
      );
      const assignments = await db.query(
        "SELECT m.measure_id, m.catalog_version, s.slug FROM measures m LEFT JOIN sectors s ON s.id = m.sector_id ORDER BY m.measure_id, m.catalog_version",
      );
      assert.deepEqual(assignments.rows, [
        { measure_id: "NULL", catalog_version: "v1.0", slug: null },
        { measure_id: "OLD", catalog_version: "v1.0", slug: "buildings" },
        { measure_id: "SAME", catalog_version: "beta", slug: "energy" },
        { measure_id: "SAME", catalog_version: "v1.0", slug: "transport" },
      ]);
      const scoreCopy = await db.query(`
      SELECT score.sector_scores -> sector.id::text AS value
      FROM municipality_scores AS score CROSS JOIN sectors AS sector
      WHERE score.id = 1 AND sector.slug IN ('energy','buildings','management') ORDER BY sector.slug
    `);
      assert.deepEqual(scoreCopy.rows, [{ value: 0 }, { value: 33.33333 }, { value: null }]);
      for (const [table, slug] of [
        ["questions", "agriculture"],
        ["measure_questions_template", "management"],
      ] as const) {
        assert.deepEqual(
          (await db.query(`SELECT s.slug FROM ${table} AS q LEFT JOIN sectors s ON q.sector_id = s.id ORDER BY q.id`))
            .rows,
          [{ slug }, { slug: null }],
        );
      }

      assert.equal((await readdir(uploads)).length, 12);
      await db.query(`
      UPDATE sectors SET slug = 'renewables', title = 'Erneuerbare Energien' WHERE slug = 'energy';
      UPDATE measures SET sector_id = NULL WHERE measure_id = 'SAME' AND catalog_version = 'v1.0';
    `);
      assert.equal(await migrateMeasureSectors(db, source, uploads), false);
      assert.deepEqual(
        (await db.query("SELECT sector FROM measures WHERE measure_id = 'SAME' ORDER BY catalog_version")).rows,
        [{ sector: "renewables" }, { sector: null }],
      );
      assert.deepEqual((await db.query("SELECT title FROM sectors WHERE slug = 'renewables'")).rows, [
        { title: "Erneuerbare Energien" },
      ]);
      assert.equal((await readdir(uploads)).length, 12);
    } finally {
      try {
        await db.query(`DROP SCHEMA ${schema} CASCADE`);
      } finally {
        await db.end();
        await rm(uploads, { recursive: true, force: true });
      }
    }
  },
);
