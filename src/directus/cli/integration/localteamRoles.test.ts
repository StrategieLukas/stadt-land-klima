import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import pg from "pg";
import { consolidateLocalteamRoles, inspectLocalteamRoles, installLocalteamSuccession } from "../localteamRoles.ts";

const connectionString = process.env.SLK_TEAM_TEST_DATABASE_URL;

test(
  "role consolidation preserves personal grants and ownership, and succession follows successful logins",
  { skip: !connectionString },
  async () => {
    const db = new pg.Client({ connectionString });
    const schema = pg.escapeIdentifier("localteam_roles_" + randomUUID().replaceAll("-", ""));
    await db.connect();
    try {
      await db.query(`CREATE SCHEMA ${schema}; SET search_path TO ${schema}, pg_catalog`);
      await db.query(`
      CREATE TABLE directus_roles(id uuid PRIMARY KEY, name text, parent uuid);
      CREATE TABLE directus_users(id uuid PRIMARY KEY, role uuid, verified boolean, status text);
      CREATE TABLE directus_policies(id uuid PRIMARY KEY, name text, admin_access boolean DEFAULT false);
      CREATE TABLE directus_access(role uuid, "user" uuid, policy uuid);
      CREATE TABLE localteams(id uuid PRIMARY KEY, admin_id uuid UNIQUE REFERENCES directus_users ON DELETE SET NULL);
      CREATE TABLE junction_directus_users_localteams(directus_users_id uuid NOT NULL REFERENCES directus_users ON DELETE CASCADE, localteam_id uuid NOT NULL REFERENCES localteams ON DELETE CASCADE, receive_mail boolean DEFAULT false);
      CREATE TABLE directus_activity("user" uuid, action text, collection text DEFAULT 'directus_users', "timestamp" timestamptz);
      CREATE TABLE retained(user_id uuid REFERENCES directus_users);
    `);
      await inspectLocalteamRoles(db);
      const legacy = randomUUID(),
        member = randomUUID(),
        editorial = randomUUID(),
        policy = randomUUID();
      const team = randomUUID(),
        owner = randomUUID(),
        first = randomUUID(),
        recent = randomUUID(),
        inactive = randomUUID(),
        editor = randomUUID();
      await db.query(
        `INSERT INTO directus_roles VALUES ($1,'LokalteamMitglied',NULL),($2,'LokalteamAdmin',$1),($3,'ErfolgsprojekteRedaktion',NULL)`,
        [member, legacy, editorial],
      );
      await db.query(
        `INSERT INTO directus_users VALUES ($1,$2,true,'active'),($3,$4,true,'active'),($5,$4,false,'active'),($6,$4,true,'suspended'),($7,$8,false,'active')`,
        [owner, legacy, first, member, recent, inactive, editor, editorial],
      );
      await db.query("INSERT INTO localteams VALUES ($1,$2)", [team, owner]);
      await db.query("INSERT INTO junction_directus_users_localteams SELECT id,$1,id=$2 FROM directus_users", [
        team,
        first,
      ]);
      await db.query("INSERT INTO directus_policies VALUES ($1,'Lokalteam-Mitglied',false)", [policy]);
      await db.query("INSERT INTO directus_access VALUES ($1,NULL,$2),(NULL,$3,$2)", [legacy, policy, owner]);
      await assert.rejects(consolidateLocalteamRoles(db), /policies or child roles/);
      const profile = async (id: string) =>
        (await db.query("SELECT role,verified FROM directus_users WHERE id=$1", [id])).rows[0];
      const admin = async () =>
        (await db.query("SELECT admin_id FROM localteams WHERE id=$1", [team])).rows[0].admin_id;
      assert.equal((await profile(owner)).role, legacy);
      await db.query("DELETE FROM directus_access WHERE role=$1", [legacy]);
      assert.equal(await consolidateLocalteamRoles(db), 1);
      assert.equal(await consolidateLocalteamRoles(db), 0);
      assert.deepEqual(await profile(owner), { role: member, verified: true });
      assert.equal(await admin(), owner);
      assert.equal((await db.query('SELECT "user" FROM directus_access')).rows[0].user, owner);
      await installLocalteamSuccession(db);
      await installLocalteamSuccession(db);
      await db.query(
        `INSERT INTO directus_activity("user",action,"timestamp") VALUES
      ($1,'login','2026-01-01'),($2,'login','2026-02-01'),($3,'login','2026-03-01'),($4,'login','2026-04-01'),($1,'update','2026-05-01')`,
        [first, recent, inactive, editor],
      );
      const remove = (id: string) => db.query("DELETE FROM directus_users WHERE id=$1", [id]);
      await db.query("INSERT INTO retained VALUES ($1)", [owner]);
      await assert.rejects(remove(owner), { code: "23503" });
      assert.equal(await admin(), owner);
      await db.query("DELETE FROM retained");
      await remove(owner);
      assert.equal(await admin(), recent);
      assert.deepEqual(await profile(recent), { role: member, verified: false });
      assert.equal(
        (
          await db.query("SELECT receive_mail FROM junction_directus_users_localteams WHERE directus_users_id=$1", [
            first,
          ])
        ).rows[0].receive_mail,
        true,
      );
      await db.query("INSERT INTO directus_access VALUES (NULL,$1,$2)", [editor, policy]);
      await remove(recent);
      assert.equal(await admin(), editor);
      await db.query("DELETE FROM directus_users WHERE id IN ($1,$2)", [editor, first]);
      assert.equal(await admin(), null);
    } finally {
      await db.query(`DROP SCHEMA ${schema} CASCADE`);
      await db.end();
    }
  },
);
