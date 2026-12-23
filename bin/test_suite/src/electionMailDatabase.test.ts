import { test } from "node:test";
import { readFileSync } from "node:fs";
import {
  currentAgreements,
  assertAccess,
} from "../../../src/directus/extensions/consent-management/src/consent/agreements.ts";
import consent from "../../../src/directus/extensions/consent-management/src/consent/endpoint/index.ts";
import { createHash } from "node:crypto";
import {
  syncAccountNewsletter,
  syncWebsiteNewsletter,
} from "../../../src/directus/extensions/consent-management/src/consent/endpoint/newsletter.js";
import { migratePackagingTaxNote } from "../../../src/directus/cli/migratePackagingTaxNote.ts";
import { migrateFeedbackCategories } from "../../../src/directus/cli/migrateFeedbackCategories.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { parseEnvFile } from "./lib/config.js";
import { installElectionMailGuard } from "../../../src/directus/cli/installElectionMailGuard.js";
import {
  blockRemainingDeliveries,
  recordDispatchOutcome,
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
      port: Number(process.env.SLK_PODMAN_DB_PORT || env.DB_PORT || 5432),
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
          candidate text, recipient text, mail_kind text, delivery_state text, completed_at timestamp, reserved_at timestamp);
        CREATE TABLE candidate(id int primary key, access_token uuid);
        INSERT INTO candidate VALUES (1,NULL),(2,NULL);
        CREATE TABLE directus_users(id uuid PRIMARY KEY,status text,email text);
        CREATE TABLE directus_extensions(id int PRIMARY KEY,bundle int,folder text,enabled boolean DEFAULT true);
        INSERT INTO directus_extensions(id,bundle,folder) VALUES (1,NULL,'consent-management'),(2,1,'hook-consent-check'),
          (3,1,'module-consent'),(4,1,'endpoint-consent');
        CREATE TABLE agreement_versions(id uuid PRIMARY KEY,type text,version text,"isCurrentVersion" boolean, legal_text text, language text);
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
      const reserved = await reserveDispatch(database, input);
      assert.equal(reserved.size, 2);
      assert.equal((await reserveDispatch(database, input)).size, 0);
      await recordDispatchOutcome(database, reserved.get("1")!, "accepted");
      await blockRemainingDeliveries(database, [reserved.get("2")!]);
      const retry = await reserveDispatch(database, input);
      assert.deepEqual([...retry.keys()], ["2"]);
      await recordDispatchOutcome(database, retry.get("2")!, "uncertain");
      assert.equal((await reserveDispatch(database, input)).size, 0);

      await database("directus_users").insert({ id: actor, status: "active", email: "account@example.org" });
      let signalStarted!: () => void;
      const started = new Promise<void>((resolve) => (signalStarted = resolve));
      let signalResume!: () => void;
      const resume = new Promise<void>((resolve) => (signalResume = resolve));
      const order: string[] = [];
      const resend = syncWebsiteNewsletter(database, "account@example.org", async () => {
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
          "slk-newsletter:" + createHash("sha256").update("account@example.org").digest("hex"),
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

      const studio = { user: actor, app: true } as Parameters<typeof assertAccess>[1];
      await assertAccess(database, studio);
      const termsId = randomUUID();
      await database("agreement_versions").insert({
        id: termsId,
        type: "terms_of_service",
        isCurrentVersion: true,
        legal_text: "Current terms",
      });
      await assert.rejects(assertAccess(database, studio), { code: "CONSENT_NOT_ACCEPTED" });
      const operator = { ...studio, admin: true } as Parameters<typeof assertAccess>[1];
      await assertAccess(database, operator);
      await assert.rejects(assertAccess(database, operator, true), { code: "CONSENT_NOT_ACCEPTED" });
      for (const id of [1, 2, 3, 4]) {
        await database("directus_extensions").where({ id }).update({ enabled: false });
        await assertAccess(database, studio);
        await database("directus_extensions").where({ id }).update({ enabled: true });
      }
      const privacyId = randomUUID();
      await database("agreement_versions").insert({
        id: privacyId,
        type: "data_protection",
        isCurrentVersion: true,
        legal_text: "Privacy",
      });
      const terms = { id: termsId, hash: createHash("sha256").update("Current terms").digest("hex") };
      const privacy = { id: privacyId, hash: createHash("sha256").update("Privacy").digest("hex") };
      const both = { terms_of_service: terms, data_protection: privacy };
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
      const submit = async (body: object) => {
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
            body: { account: actor, ...body },
            is: () => true,
          },
          response,
        );
        return status;
      };
      assert.equal(await submit({ ...both, account: randomUUID() }), 409);
      assert.equal(await submit({ terms_of_service: terms }), 409);
      assert.equal(await submit({ ...both, data_protection: { ...privacy, hash: terms.hash } }), 409);
      assert.equal((await database("user_consent")).length, 0);
      assert.deepEqual((await Promise.all(Array.from({ length: 4 }, () => submit(both)))).sort(), [200, 200, 201, 429]);
      const receipts = await database("user_consent").where({ user_id: actor });
      assert.deepEqual(receipts.map((row) => row.accepted_text_hash).sort(), [privacy.hash, terms.hash].sort());
      await assertAccess(database, studio);
      await database("newsletter_requests")
        .where({ subject: "consent-accept:" + actor })
        .delete();
      await database("agreement_versions").where({ id: privacyId }).update({ isCurrentVersion: false });
      await assertAccess(database, studio);
      const updated = { id: randomUUID(), hash: createHash("sha256").update("Updated").digest("hex") };
      await database("agreement_versions").insert({
        id: updated.id,
        type: "data_protection",
        isCurrentVersion: true,
        legal_text: "Updated",
      });
      await assert.rejects(assertAccess(database, studio), { code: "CONSENT_NOT_ACCEPTED" });
      assert.equal(await submit(both), 409);
      assert.equal(await submit({ data_protection: updated }), 201);
      await assertAccess(database, studio);
      assert.equal((await database("user_consent")).length, 3);
      await database("agreement_versions").where({ id: privacyId }).update({ isCurrentVersion: true });
      await assert.rejects(currentAgreements(database, actor), { code: "CONSENT_CONFIGURATION_ERROR" });
      await database("agreement_versions").where({ type: "terms_of_service" }).update({ isCurrentVersion: false });
      await database("agreement_versions").where({ id: privacyId }).update({ isCurrentVersion: false });
      await database("agreement_versions").where({ id: updated.id }).update({ legal_text: " " });
      await assert.rejects(assertAccess(database, studio), { code: "CONSENT_CONFIGURATION_ERROR" });
      assert.equal(await migrateFeedbackCategories(client), 2);
      assert.equal(await migrateFeedbackCategories(client), 0);
      assert.deepEqual(await database("feedback").where({ type: "localteam" }).orderBy("id").pluck("content"), [
        "found",
        "join",
      ]);
      const oldNote =
        "<p>Einleitung</p><p>In Bayern ist die Erhebung der Verpackungssteuer von der Landesregierung Mitte 2025 verboten worden, d.h. alle Kommunen in Bayern erhalten hier zwingend Rot.</p>";
      await client.query(`
        CREATE TABLE measure_catalog(id int PRIMARY KEY, name text);
        INSERT INTO measure_catalog VALUES (1,'v1.0'),(2,'beta');
        CREATE TABLE measures(catalog_version int,measure_id text,description_verification text,date_updated timestamp);
      `);
      await client.query(
        "INSERT INTO measures VALUES (1,'IWK_11',$1,NULL),(2,'IWK_11',$1,NULL),(1,'IWK_10',$1,NULL),(1,'IWK_11','Custom note',NULL)",
        [oldNote],
      );
      assert.equal(await migratePackagingTaxNote(client), 1);
      assert.equal(await migratePackagingTaxNote(client), 0);
      assert.match(
        (await database("measures").whereNotNull("date_updated").first()).description_verification,
        /^<p>Einleitung<\/p><p>.*Nicht anwendbar.*ausgeschlossen.*<\/p>$/,
      );
      assert.equal((await database("measures").where({ description_verification: oldNote })).length, 2);
      assert.equal((await database("measures").where({ description_verification: "Custom note" })).length, 1);
      const script = readFileSync(new URL("../../db_exports/strip_personal_data.sql", import.meta.url), "utf8");
      const candidates = script.slice(
        script.indexOf("CREATE TEMP TABLE temp_candidate_replacements"),
        script.indexOf("UPDATE feedback"),
      );
      await client.query(`
        CREATE TEMP TABLE temp_users_to_replace (id int);
        CREATE TEMP TABLE temp_editor_name_count (total int);
        INSERT INTO temp_editor_name_count VALUES (1);
        CREATE TEMP TABLE temp_anon_name_pool (name_index int, first_name text, last_name text, email text);
        INSERT INTO temp_anon_name_pool VALUES (1,'A','B','a@example.invalid'), (2,'C','D','c@example.invalid');
        ALTER TABLE candidate ADD COLUMN name text, ADD COLUMN email text;
      `);
      await assert.rejects(client.query(candidates), /Not enough anonymized names for all candidates/);
      await client.query("INSERT INTO temp_anon_name_pool VALUES (3,'E','F','e@example.invalid')");
      await client.query(candidates);
      assert.deepEqual(await database("candidate").orderBy("id").pluck("email"), [
        "c@example.invalid",
        "e@example.invalid",
      ]);
      const sanitize = script.slice(
        script.indexOf("UPDATE feedback"),
        script.indexOf(";", script.indexOf("DELETE FROM feedback")) + 1,
      );
      await client.query(`
        CREATE TABLE answers (explanation text);
        INSERT INTO answers VALUES ('Contact private@example.invalid');
        ALTER TABLE elections ADD COLUMN candidate_email_reply_to text, ADD COLUMN candidate_email_cc text;
        UPDATE elections SET candidate_email_reply_to='private@example.invalid', candidate_email_cc='private@example.invalid';
        ALTER TABLE feedback ADD COLUMN notification_email text;
        UPDATE feedback SET notification_email='private@example.invalid';
        CREATE TABLE ratings_measures (assessment_draft json, internal_note text);
        INSERT INTO ratings_measures VALUES ('{"internal_note":"private"}', 'private');
        CREATE TABLE form_responses (sender_email text, response_data jsonb);
        INSERT INTO form_responses VALUES ('private@example.invalid', '{"text":"private"}');
        CREATE TABLE role_invitation_requests (subject text);
        INSERT INTO role_invitation_requests VALUES ('private');
        CREATE TABLE articles (title text, submitter_email text);
        INSERT INTO articles VALUES ('Public title', 'private@example.invalid');
      `);
      await client.query(sanitize);
      assert.equal((await database("answers").whereNotNull("explanation")).length, 0);
      assert.equal((await database("elections").whereNotNull("candidate_email_reply_to")).length, 0);
      assert.equal((await database("elections").whereNotNull("candidate_email_cc")).length, 0);
      assert.equal((await database("feedback").whereNotNull("notification_email")).length, 0);
      assert.deepEqual(await database("ratings_measures"), [{ assessment_draft: null, internal_note: null }]);
      assert.deepEqual(await database("form_responses"), []);
      assert.deepEqual(await database("role_invitation_requests"), []);
      assert.deepEqual(await database("articles"), [{ title: "Public title", submitter_email: null }]);
      await client.query(
        "DROP TABLE answers, ratings_measures, form_responses, role_invitation_requests; ALTER TABLE feedback DROP COLUMN notification_email; ALTER TABLE elections DROP COLUMN candidate_email_cc, DROP COLUMN candidate_email_reply_to; ALTER TABLE articles DROP COLUMN submitter_email",
      );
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
