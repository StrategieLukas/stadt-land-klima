import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { parseEnvFile } from "./lib/config.js";
import { installElectionMailGuard } from "../../../src/directus/cli/installElectionMailGuard.js";
import {
  reserveDispatch,
  sendBeforePublication,
} from "../../../src/directus/extensions/election-check/src/mail-governance.js";

const cli = createRequire(new URL("../../../src/directus/cli/package.json", import.meta.url));
const extension = createRequire(
  new URL("../../../src/directus/extensions/election-check/package.json", import.meta.url),
);
const pg = cli("pg");
const knex = extension("knex");
class TestPgClient extends extension("knex/lib/dialects/postgres/index.js") {
  _driver() {
    return pg;
  }
}

test(
  "Wahlcheck backfill, permanent publication and transport handoff locking",
  { skip: process.env.SLK_ELECTION_MAIL_DATABASE_TEST !== "1", timeout: 30_000 },
  async () => {
    const env = parseEnvFile(fileURLToPath(new URL("../../../src/directus/.env", import.meta.url)));
    assert.notEqual(env.SLK_ENV, "production");
    const connection = {
      host: "127.0.0.1",
      port: Number(env.DB_PORT || 5432),
      database: env.DB_DATABASE,
      user: env.DB_USER,
      password: env.DB_PASSWORD,
    };
    const schema = `slk_mail_test_${randomUUID().replaceAll("-", "")}`;
    const client = new pg.Client(connection);
    await client.connect();
    const database: Parameters<typeof sendBeforePublication>[0] = knex({
      client: TestPgClient,
      connection,
      searchPath: [schema],
      pool: { min: 0, max: 2 },
    });
    try {
      await client.query(`
        CREATE SCHEMA "${schema}";
        SET search_path TO "${schema}";
        CREATE TABLE elections (
          id uuid PRIMARY KEY, is_approved boolean DEFAULT true, is_public boolean,
          has_been_public boolean NOT NULL DEFAULT false, wahlcheck_completion_count integer
        );
        CREATE TABLE directus_revisions (collection text, item text, data json, delta json);
        SET lock_timeout = '300ms';
      `);
      const draft = randomUUID();
      const published = randomUUID();
      const previous = randomUUID();
      const delta = randomUUID();
      const completed = randomUUID();
      await client.query(
        `INSERT INTO elections (id, is_public, wahlcheck_completion_count)
         VALUES ($1, null, null), ($2, true, null), ($3, false, 0), ($4, false, 0), ($5, false, 1)`,
        [draft, published, previous, delta, completed],
      );
      await client.query(
        `INSERT INTO directus_revisions VALUES
           ('elections', $1, '{"is_public":false}', null),
           ('other', $1, '{"is_public":true}', null),
           ('elections', $2, '{"is_public":true}', null),
           ('elections', $3, null, '{"is_public":true}')`,
        [draft, previous, delta],
      );
      await installElectionMailGuard(client, schema);
      assert.deepEqual(await database("elections").where({ has_been_public: false }).pluck("id"), [draft]);
      const publish = () => client.query("UPDATE elections SET is_public = true WHERE id = $1", [draft]);
      let handoffs = 0;
      const allowed = await sendBeforePublication(database, draft, async () => {
        handoffs++;
        // A second connection cannot commit publication halfway through the transport call.
        await assert.rejects(publish(), { code: "55P03" });
      });
      assert.equal(allowed, true);
      await publish();
      await client.query("INSERT INTO elections (id, is_public) VALUES ($1, true)", [randomUUID()]);
      await client.query("UPDATE elections SET is_public = false, has_been_public = false");
      await installElectionMailGuard(client, schema);
      assert.deepEqual(await database("elections").where({ has_been_public: false }).pluck("id"), []);
      assert.equal(await sendBeforePublication(database, draft, async () => handoffs++), false);
      assert.equal(handoffs, 1);
      await assert.rejects(
        reserveDispatch(database, {
          election: draft,
          actor: randomUUID(),
          kind: "invitation",
          digest: "",
          test: true,
          recipients: [],
        }),
        /Nach der Veröffentlichung/,
      );
    } finally {
      await database.destroy();
      try {
        await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      } finally {
        await client.end();
      }
    }
  },
);
