import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import pg from "pg";
import {
  migrateLocalteamMemberships,
  preflightLocalteamMemberships,
  pruneIncompleteMemberships,
} from "../migrateLocalteamMemberships.ts";

const connectionString = process.env.SLK_TEAM_TEST_DATABASE_URL;
const links = "junction_directus_users_localteams";

test(
  "localteam migration preserves optional links, preferences and team rosters, including concurrent writes",
  { skip: !connectionString },
  async () => {
    const db = new pg.Client({ connectionString });
    const peer = new pg.Client({ connectionString });
    const schema = pg.escapeIdentifier("localteam_fixture_" + randomUUID().replaceAll("-", ""));
    await db.connect();
    await peer.connect();
    try {
      await db.query(`CREATE SCHEMA ${schema}; SET search_path TO ${schema}, pg_catalog`);
      await peer.query(`SET search_path TO ${schema}, pg_catalog`);
      await preflightLocalteamMemberships(db);
      assert.equal(await pruneIncompleteMemberships(db), 0);
      await db.query(`
        CREATE TABLE directus_users(id uuid PRIMARY KEY);
        CREATE TABLE localteams(id uuid PRIMARY KEY, admin_id uuid UNIQUE REFERENCES directus_users ON DELETE SET NULL);
        CREATE TABLE ${links}(id serial PRIMARY KEY, directus_users_id uuid REFERENCES directus_users ON DELETE SET NULL,
          localteam_id uuid REFERENCES localteams ON DELETE SET NULL);
      `);
      const owner = randomUUID(),
        member = randomUUID(),
        other = randomUUID(),
        solo = randomUUID();
      const a = randomUUID(),
        b = randomUUID();
      await db.query("INSERT INTO directus_users VALUES ($1), ($2), ($3), ($4)", [owner, member, other, solo]);
      await db.query("INSERT INTO localteams VALUES ($1, $2), ($3, NULL)", [a, owner, b]);
      const add = (user: string | null, team: string | null, client = db) =>
        client.query(`INSERT INTO ${links}(directus_users_id, localteam_id) VALUES ($1, $2)`, [user, team]);
      const admin = (user: string | null, team: string, client = db) =>
        client.query("UPDATE localteams SET admin_id=$1 WHERE id=$2", [user, team]);
      const rows = async () => (await db.query(`SELECT * FROM ${links} ORDER BY id`)).rows;

      await add(owner, a);
      await add(member, a);
      await add(member, a);
      await add(member, null);
      await add(null, a);
      await add(null, null);
      await preflightLocalteamMemberships(db); // Legacy schema before mail preferences.
      await db.query(`ALTER TABLE ${links} ADD COLUMN receive_mail boolean NOT NULL DEFAULT false`);
      await db.query(`UPDATE ${links} SET receive_mail=true WHERE id=2`);
      const conflicting = await rows();
      await assert.rejects(preflightLocalteamMemberships(db), /mail preferences/);
      await assert.rejects(pruneIncompleteMemberships(db), /mail preferences/);
      await assert.rejects(migrateLocalteamMemberships(db), /mail preferences/);
      assert.deepEqual(await rows(), conflicting);

      await db.query(`UPDATE ${links} SET receive_mail=true WHERE id=3`);
      await admin(member, b);
      await assert.rejects(preflightLocalteamMemberships(db), /Multiple localteams/);
      await admin(null, b);
      await preflightLocalteamMemberships(db);
      await add(member, b); // Drift after preflight must still roll back under lock.
      const drifted = await rows();
      await assert.rejects(pruneIncompleteMemberships(db), /Multiple localteams/);
      await assert.rejects(migrateLocalteamMemberships(db), /Multiple localteams/);
      assert.deepEqual(await rows(), drifted);
      await db.query(`DELETE FROM ${links} WHERE localteam_id=$1`, [b]);

      // A prior release installed a column-specific assignment guard.
      await db.query(`CREATE FUNCTION slk_check_localteam_assignment() RETURNS trigger LANGUAGE plpgsql
          AS $$ BEGIN RETURN NEW; END $$;
        CREATE TRIGGER slk_check_team_member BEFORE INSERT OR UPDATE OF localteam_id, directus_users_id ON ${links}
          FOR EACH ROW EXECUTE FUNCTION slk_check_localteam_assignment()`);
      const complete = (await rows()).filter((r) => r.directus_users_id && r.localteam_id);
      assert.equal(await pruneIncompleteMemberships(db), 3);
      assert.equal(await pruneIncompleteMemberships(db), 0);
      assert.deepEqual(await rows(), complete);
      const guards = await db.query(
        "SELECT 1 FROM pg_trigger WHERE tgrelid=$1::regclass AND tgname='slk_check_team_member' AND tgenabled='O'",
        [links],
      );
      assert.equal(guards.rowCount, 1, "The assignment guard must survive preparation");
      // Mirror Directus' UUID recast and declarative schema change after the legacy cleanup.
      await db.query(`ALTER TABLE ${links} ALTER COLUMN directus_users_id TYPE uuid USING directus_users_id::uuid`);
      await db.query(`ALTER TABLE ${links}
        DROP CONSTRAINT ${links}_directus_users_id_fkey, DROP CONSTRAINT ${links}_localteam_id_fkey,
        ALTER COLUMN directus_users_id SET NOT NULL, ALTER COLUMN localteam_id SET NOT NULL,
        ADD FOREIGN KEY (directus_users_id) REFERENCES directus_users ON DELETE CASCADE,
        ADD FOREIGN KEY (localteam_id) REFERENCES localteams ON DELETE CASCADE`);
      await assert.rejects(add(null, a), { code: "23502" });
      await assert.rejects(add(member, null), { code: "23502" });
      const original = await rows();
      assert.equal(await migrateLocalteamMemberships(db), 1);
      assert.equal(await migrateLocalteamMemberships(db), 0);
      assert.deepEqual(
        await rows(),
        original.filter((r) => r.id !== 3),
      );
      await assert.rejects(add(member, a), { code: "23505" });
      await assert.rejects(add(member, b), { code: "23505" });
      await assert.rejects(admin(member, b), { code: "23505" });
      await assert.rejects(db.query(`UPDATE ${links} SET localteam_id=$1 WHERE id=1`, [b]), { code: "23505" });
      await admin(other, b); // Founder is created before membership.
      await assert.rejects(add(other, a), { code: "23505" });
      await add(other, b);
      await admin(null, b);
      await db.query(`UPDATE ${links} SET localteam_id=$1 WHERE id=2`, [b]);
      assert.equal((await rows())[1].receive_mail, false, "transfer must not carry opt-in across teams");
      await db.query("DELETE FROM localteams WHERE id=$1", [b]);
      assert.deepEqual(
        (await rows()).map((r) => r.directus_users_id),
        [owner],
      );
      await add(member, a);
      await db.query("DELETE FROM directus_users WHERE id=$1", [member]);
      assert.deepEqual(
        (await rows()).map((r) => r.directus_users_id),
        [owner],
      );
      await db.query("INSERT INTO localteams VALUES ($1, NULL)", [b]);

      const race = async (left: Promise<unknown>, right: Promise<unknown>, code: string) => {
        const results = await Promise.allSettled([left, right]);
        assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
        assert.equal(results.find((r) => r.status === "rejected")?.reason.code, code);
        await preflightLocalteamMemberships(db);
      };
      await race(add(solo, a), add(solo, b, peer), "23505");
      await race(admin(other, b), add(other, a, peer), "23505");
    } finally {
      await peer.end();
      await db.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await db.end();
    }
  },
);
