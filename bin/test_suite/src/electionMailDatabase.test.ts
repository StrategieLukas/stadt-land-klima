import { test } from "node:test";
import { readFileSync } from "node:fs";
import consent from "../../../src/directus/extensions/consent-management/src/consent/endpoint/index.ts";
import { createHash } from "node:crypto";
import { syncAccountNewsletter } from "../../../src/directus/extensions/consent-management/src/consent/endpoint/newsletter.js";
import { migrateFeedbackCategories } from "../../../src/directus/cli/migrateFeedbackCategories.js";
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
      await client.query(`
        CREATE TABLE election_mail_approvals(id uuid, election uuid, approval_digest text, approved_at timestamp);
        CREATE TABLE election_mail_deliveries(id uuid, election uuid, actor uuid, approval uuid,
          candidate text, recipient text, mail_kind text, delivery_state text, reserved_at timestamp);
        CREATE TABLE candidate(id int primary key, access_token uuid);
        INSERT INTO candidate VALUES (1,NULL),(2,NULL);
        CREATE TABLE directus_users(id uuid PRIMARY KEY,status text,email text);
        CREATE TABLE agreement_versions(id uuid PRIMARY KEY,type text,"isCurrentVersion" boolean, legal_text text, language text);
        CREATE TABLE user_consent(user_id uuid, consent_target uuid, date_created timestamp, accepted_language text, accepted_text_hash text, id serial);
        CREATE TABLE newsletter_requests(id uuid, subject text, created_at timestamp);
        CREATE TABLE feedback(id int PRIMARY KEY,type text,title text,content text, sender_name text,
          sender_contact text, internal_response_summary text,screenshot text);
        INSERT INTO feedback(id,type,content,screenshot) VALUES
          (1,'bug','ordinary','private-one'),(2,'suggestion','ordinary','private-two'),
          (3,'privacy_request','protected',NULL),(4,'illegal_content','protected',NULL),
          (5,'onboarding','found',NULL),(6,'localteam_join','join',NULL);
      `);
      await database("election_mail_approvals").insert({
        id: randomUUID(),
        election: draft,
        approval_digest: "approved",
      });
      const actor = randomUUID();
      const input = {
        election: draft,
        actor,
        kind: "invitation",
        digest: "approved",
        test: false,
        recipients: [1, 2].map((candidate) => ({ candidate, recipient: candidate + "@example.invalid" })),
      };
      await assert.rejects(
        reserveDispatch(database, {
          ...input,
          prepare: async (trx, pending) => {
            assert.equal(pending.size, 2);
            await trx("candidate").where({ id: 1 }).update({ access_token: randomUUID() });
            throw new Error("simulated token write failure");
          },
        }),
        /simulated token/,
      );
      assert.equal((await database("election_mail_deliveries")).length, 0);
      assert.deepEqual(await database("candidate").pluck("access_token"), [null, null]);
      assert.equal((await reserveDispatch(database, input)).size, 2);
      assert.equal((await reserveDispatch(database, input)).size, 0);

      await database("directus_users").insert({ id: actor, status: "active", email: "account@example.org" });
      let signalStarted!: () => void;
      const started = new Promise<void>((resolve) => (signalStarted = resolve));
      let signalResume!: () => void;
      const resume = new Promise<void>((resolve) => (signalResume = resolve));
      const order: string[] = [];
      const resend = syncAccountNewsletter(database, actor, "resend", async () => {
        signalStarted();
        await resume;
        order.push("resent");
        return { state: "pending", canRequest: true };
      });
      await Promise.race([started, resend]);
      const cancellation = syncAccountNewsletter(database, actor, "unsubscribe", async () => {
        order.push("cancelled");
        return { state: "unsubscribed", canRequest: true };
      });
      try {
        const {
          rows: [lock],
        } = await client.query("SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0)) AS available", [
          "slk-newsletter:" + actor,
        ]);
        assert.equal(lock.available, false);
      } finally {
        signalResume();
      }
      await Promise.all([resend, cancellation]);
      assert.deepEqual(order, ["resent", "cancelled"]);
      await assert.rejects(
        syncAccountNewsletter(database, actor, "status", async () => {
          throw new Error("provider unavailable");
        }),
        /provider unavailable/,
      );
      assert.equal((await database("newsletter_requests").where({ subject: "newsletter-status:" + actor })).length, 1);

      const termsId = randomUUID();
      await database("agreement_versions").insert({
        id: termsId,
        type: "terms_of_service",
        isCurrentVersion: true,
        legal_text: "Current terms",
      });
      let accept!: (req: unknown, res: unknown) => Promise<unknown>;
      const router = {
        get() {},
        delete() {},
        post(path: string, handler: typeof accept) {
          if (path === "/accept") accept = handler;
        },
      };
      type ConsentArgs = Parameters<typeof consent.handler>;
      consent.handler(router as unknown as ConsentArgs[0], { database, services: {} } as ConsentArgs[1]);
      const submit = async () => {
        let status = 0;
        const response = {
          setHeader() {},
          status(code: number) {
            status = code;
            return this;
          },
          json() {},
        };
        await accept(
          {
            accountability: { user: actor },
            body: { termsId, termsHash: createHash("sha256").update("Current terms").digest("hex") },
          },
          response,
        );
        return status;
      };
      assert.deepEqual((await Promise.all(Array.from({ length: 6 }, submit))).sort(), [200, 200, 200, 200, 201, 429]);
      assert.equal((await database("user_consent")).length, 1);
      assert.equal(await migrateFeedbackCategories(client), 2);
      assert.equal(await migrateFeedbackCategories(client), 0);
      assert.deepEqual(await database("feedback").where({ type: "localteam" }).orderBy("id").pluck("content"), [
        "found",
        "join",
      ]);
      const script = readFileSync(new URL("../../db_exports/strip_personal_data.sql", import.meta.url), "utf8");
      const sanitize = script.slice(
        script.indexOf("UPDATE feedback"),
        script.indexOf(";", script.indexOf("DELETE FROM feedback")) + 1,
      );
      await client.query(sanitize);
      assert.deepEqual(await database("feedback").orderBy("id").pluck("type"), [
        "bug",
        "suggestion",
        "localteam",
        "localteam",
      ]);
      assert.equal((await database("feedback").whereNotNull("screenshot")).length, 0);
      assert.equal((await database("newsletter_requests")).length, 0);
      await client.query("DROP TABLE newsletter_requests; ALTER TABLE feedback DROP COLUMN screenshot");
      await client.query(sanitize);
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
