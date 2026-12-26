import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import pg from "pg";

const connectionString = process.env.SLK_TEAM_TEST_DATABASE_URL;

for (const withEmail of [true, false]) {
  test(
    `sanitized exports clear personal credentials and addresses (public_email present: ${withEmail})`,
    { skip: !connectionString },
    async () => {
      const sql = readFileSync(
        new URL("../../../../bin/db_exports/strip_personal_data.sql", import.meta.url),
        "utf8",
      ).replace(/^\\set ON_ERROR_STOP on/, "");
      const db = new pg.Client({ connectionString });
      const schema = pg.escapeIdentifier("export_fixture_" + randomUUID().replaceAll("-", ""));
      await db.connect();
      try {
        // Restrict search_path to a unique disposable schema. Never run the export against application tables.
        await db.query(`CREATE SCHEMA ${schema}; SET search_path TO ${schema}, pg_catalog;
    CREATE TABLE directus_roles (id int,name text);
    INSERT INTO directus_roles VALUES (1,'Frontend-Server'),(2,'Member');
    CREATE TABLE directus_users (id int, role int, status text DEFAULT 'active', first_name text, last_name text, email text, location text,title text,description text,tags text,bio text,phone text,auth_data text,external_identifier text,tfa_secret text DEFAULT 'sensitive',password text DEFAULT 'sensitive',token text DEFAULT 'sensitive'${withEmail ? ", public_email text DEFAULT 'display@example.org'" : ""});
    INSERT INTO directus_users(id,role,first_name,email) VALUES (1,2,'Clifford','person@example.org'),(2,1,'Frontend','frontend-server@stadt-land-klima.de'),(3,2,'Directus','frontend-public@stadt-land-klima.de');
    CREATE TABLE editors (internal_comment text);
    CREATE TABLE candidate(id int, name text, email text, access_token uuid);
    CREATE TABLE feedback(type text,sender_name text,sender_contact text,title text,content text,internal_response_summary text);
    CREATE TABLE localteams(internal_comment text);
    CREATE TABLE municipalities(id int, public_contact text,preview_token text);
    CREATE TABLE edit_states(owner_name text, mutations text, draft_blocks json);
    INSERT INTO edit_states VALUES ('Editor','private history','[{"text":"private block"}]');
    CREATE TABLE directus_notifications(id int); CREATE TABLE directus_sessions(id int);
    CREATE TABLE directus_comments(id int); CREATE TABLE directus_activity(id int);`);
        await db.query(sql);
        assert.equal((await db.query("SELECT * FROM edit_states")).rowCount, 0);
        const { rows } = await db.query("SELECT * FROM directus_users ORDER BY id");
        assert.equal(rows.length, 3);
        assert.equal(rows[1].email, "frontend-server@stadt-land-klima.de");
        assert.match(rows[1].token, /^[0-9a-f]{64}$/);
        for (const row of rows) {
          assert.equal(row.password, null);
          assert.equal(row.tfa_secret, null);
          if (withEmail) assert.equal(row.public_email, null);
          if (row.id === 2) continue;
          assert.equal(row.token, null);
          assert.ok(!["Clifford", "Directus"].includes(row.first_name));
          assert.ok(!["person@example.org", "frontend-public@stadt-land-klima.de"].includes(row.email));
        }
      } finally {
        await db.query("ROLLBACK");
        await db.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
        await db.end();
      }
    },
  );
}
