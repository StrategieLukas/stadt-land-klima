import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import pg from "pg";
import { migrateOrganisationTeams, preflightOrganisationTeams } from "../migrateOrganisationTeams.ts";

const connectionString = process.env.SLK_TEAM_TEST_DATABASE_URL;
test(
  "organisation upgrade preserves partial legacy data, links and subsequent editor changes",
  { skip: !connectionString },
  async () => {
    const db = new pg.Client({ connectionString });
    const schema = pg.escapeIdentifier("team_fixture_" + randomUUID().replaceAll("-", ""));
    await db.connect();
    try {
      await db.query(`CREATE SCHEMA ${schema}; SET search_path TO ${schema}, pg_catalog;
      CREATE TABLE organisation_teams(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),team_key text UNIQUE NOT NULL,
        label text NOT NULL, category text, sort integer, status text, accepts_jobs boolean DEFAULT true,
        description text, email text, tasks json, contacts json,head uuid,deputy uuid);
      CREATE TABLE directus_users(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),slk_team json);
      CREATE TABLE junction_directus_users_organisation_teams(id serial PRIMARY KEY, directus_users_id uuid, organisation_teams_id uuid REFERENCES organisation_teams ON DELETE CASCADE);
      CREATE TABLE job_offers_organisation_teams(id serial PRIMARY KEY,job_offers_id integer, organisation_teams_id uuid REFERENCES organisation_teams ON DELETE CASCADE);
      INSERT INTO directus_users(slk_team) VALUES ('["technik","finance","missing"]');
      INSERT INTO organisation_teams(team_key,label,email,tasks,contacts) VALUES
        ('finance','Custom finance',NULL,NULL,NULL),
        ('vorstand','Board','board@example.org','["A"]',NULL),
        ('kassenwart','Treasurer','treasurer@example.org','["A","B"]','[{"type":"phone","value":"+491234567"}]');
      UPDATE organisation_teams SET head=gen_random_uuid() WHERE team_key='kassenwart';
      INSERT INTO job_offers_organisation_teams (job_offers_id,organisation_teams_id)
        SELECT 1,id FROM organisation_teams WHERE team_key IN ('kassenwart','vorstand');
      INSERT INTO job_offers_organisation_teams (job_offers_id,organisation_teams_id)
        SELECT n,id FROM organisation_teams CROSS JOIN (VALUES(2),(2)) links(n) WHERE team_key='kassenwart';`);
      await db.query(
        "INSERT INTO organisation_teams(team_key,label,email) VALUES ('board','Other','other@example.org')",
      );
      await assert.rejects(preflightOrganisationTeams(db), /Conflicting email on vorstand and board/);
      await assert.rejects(migrateOrganisationTeams(db), /Conflicting email on vorstand and board/);
      await db.query("DELETE FROM organisation_teams WHERE team_key='board'");
      await db.query("UPDATE organisation_teams SET description=team_key WHERE team_key IN ('vorstand','kassenwart')");
      await assert.rejects(preflightOrganisationTeams(db), /Conflicting description/);
      await assert.rejects(migrateOrganisationTeams(db), /Conflicting description/);
      await db.query("UPDATE organisation_teams SET description=NULL");
      await db.query("UPDATE organisation_teams SET email='invalid' WHERE team_key='kassenwart'");
      await assert.rejects(preflightOrganisationTeams(db), /Invalid board or treasurer email/);
      await assert.rejects(migrateOrganisationTeams(db), /Invalid board or treasurer email/);
      await db.query("UPDATE organisation_teams SET email='treasurer@example.org' WHERE team_key='kassenwart'");
      await db.query("UPDATE organisation_teams SET contacts=$1 WHERE team_key='vorstand'", [
        JSON.stringify(Array.from({ length: 19 }, (_, i) => ({ type: "phone", value: "+491234" + i }))),
      ]);
      await assert.rejects(preflightOrganisationTeams(db), /20 public contact limit/);
      await assert.rejects(migrateOrganisationTeams(db), /20 public contact limit/);
      await db.query("UPDATE organisation_teams SET contacts=NULL WHERE team_key='vorstand'");
      await assert.rejects(preflightOrganisationTeams(db), /Unmapped/);
      await assert.rejects(migrateOrganisationTeams(db), /Unmapped/);
      assert.equal((await db.query("SELECT * FROM organisation_teams")).rowCount, 3);
      assert.deepEqual((await db.query("SELECT slk_team FROM directus_users")).rows[0].slk_team, [
        "technik",
        "finance",
        "missing",
      ]);
      await db.query(`UPDATE directus_users SET slk_team='["technik","finance"]'`);
      await preflightOrganisationTeams(db);
      await migrateOrganisationTeams(db);
      const assignments = async () =>
        (
          await db.query(
            "SELECT t.team_key FROM junction_directus_users_organisation_teams j JOIN organisation_teams t ON t.id=j.organisation_teams_id ORDER BY 1",
          )
        ).rows.map((r) => r.team_key);
      assert.deepEqual(await assignments(), ["board", "finances", "software_development"]);
      assert.equal((await db.query("SELECT slk_team FROM directus_users")).rows[0].slk_team, null);
      assert.equal(
        (await db.query("SELECT label FROM organisation_teams WHERE team_key='finances'")).rows[0].label,
        "Custom finance",
      );
      const board = (await db.query("SELECT * FROM organisation_teams WHERE team_key='board'")).rows[0];
      assert.equal(board.email, "board@example.org");
      assert.deepEqual(board.tasks, ["A", "B"]);
      assert.deepEqual(board.contacts, [
        { type: "phone", value: "+491234567" },
        { type: "email", value: "treasurer@example.org", label: "Treasurer" },
      ]);
      assert.equal(
        (await db.query("SELECT * FROM job_offers_organisation_teams WHERE organisation_teams_id=$1", [board.id]))
          .rowCount,
        2,
      );
      await assert.rejects(
        db.query("INSERT INTO job_offers_organisation_teams (job_offers_id,organisation_teams_id) VALUES (3,$1)", [
          board.id,
        ]),
        /accepting jobs/,
      );
      await assert.rejects(
        db.query("UPDATE organisation_teams SET team_key='different' WHERE team_key='board'"),
        /cannot be changed/,
      );
      for (const key of ["finance", "not valid"])
        await assert.rejects(
          db.query("INSERT INTO organisation_teams (team_key,label) VALUES ($1,'Test')", [key]),
          /reserved/,
        );
      await assert.rejects(
        db.query(
          "INSERT INTO junction_directus_users_organisation_teams (directus_users_id,organisation_teams_id) SELECT directus_users_id,organisation_teams_id FROM junction_directus_users_organisation_teams",
        ),
        { code: "23505" },
      );
      await db.query(
        "DELETE FROM junction_directus_users_organisation_teams WHERE organisation_teams_id=(SELECT id FROM organisation_teams WHERE team_key='finances')",
      );
      await preflightOrganisationTeams(db);
      await migrateOrganisationTeams(db);
      assert.deepEqual(await assignments(), ["board", "software_development"]);
      assert.deepEqual(
        (await db.query("SELECT contacts FROM organisation_teams WHERE id=$1", [board.id])).rows[0].contacts,
        board.contacts,
      );
      assert.equal((await db.query("SELECT * FROM organisation_teams")).rowCount, 11);
      await db.query("ALTER TABLE directus_users DROP COLUMN slk_team");
      await preflightOrganisationTeams(db);
      await migrateOrganisationTeams(db);
    } finally {
      await db.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await db.end();
    }
  },
);
