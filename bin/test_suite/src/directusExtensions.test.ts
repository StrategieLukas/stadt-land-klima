import * as validation from "../../../src/directus/extensions/election-check/src/validationError.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { BRAND_COLORS } from "../../../src/frontend/utils/blokkliColors.ts";

const extensions = new URL("../../../src/directus/extensions/", import.meta.url);
const frontend = createRequire(new URL("../../../src/frontend/package.json", import.meta.url));
const vue = frontend("vue") as typeof import("../../../src/frontend/node_modules/vue/dist/vue.js");
const compiler = frontend(
  "@vue/compiler-sfc",
) as typeof import("../../../src/frontend/node_modules/@vue/compiler-sfc/dist/compiler-sfc.js");
const ssr = frontend(
  "@vue/server-renderer",
) as typeof import("../../../src/frontend/node_modules/@vue/server-renderer/dist/server-renderer.js");

function load<T>(name: string, globals: Record<string, unknown> = {}, dependencies: Record<string, unknown> = {}): T {
  const file = new URL(name, extensions);
  const content = readFileSync(file, "utf8");
  const source = name.endsWith(".vue")
    ? compiler.compileScript(compiler.parse(content).descriptor, { id: name, inlineTemplate: true }).content
    : content;
  const module = { exports: {} };
  const require = createRequire(file);
  runInNewContext(
    ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
      .outputText,
    {
      module,
      exports: module.exports,
      console,
      process: { env: {} },
      URL,
      URLSearchParams,
      AbortSignal,
      require: (id: string) => (id in dependencies ? dependencies[id] : require(id)),
      ...globals,
    },
  );
  return module.exports as T;
}

type Handler = (request: Record<string, unknown>, reply: ReturnType<typeof response>) => Promise<unknown>;
function response() {
  return {
    code: 200,
    body: undefined as unknown,
    status(code: number) {
      this.code = code;
      return this;
    },
    json(body: unknown) {
      this.body = body;
      return this;
    },
  };
}

const governance = load<typeof import("../../../src/directus/extensions/election-check/src/mail-governance.js")>(
  "election-check/src/mail-governance.ts",
  {},
  { "./validationError.ts": { ActionValidationError: Error } },
);

async function dispatchElectionMails(options: {
  disabled?: unknown;
  changeAfterFirst?: "answer" | "address" | "approval";
  published?: boolean;
  hiddenAgain?: boolean;
  publishAfter?: number;
  kind?: "invitation" | "reminder" | "thank_you";
  testMode?: boolean;
  alreadyReserved?: boolean;
  confirmed?: { candidate: string; recipient: string }[];
  healthy?: boolean;
  previousAccepted?: boolean;
  addresses?: string[];
  answered?: number[];
  effects?: string[];
  interruptedInvitations?: { candidate: string; recipient: string }[];
  candidateSendsFail?: boolean;
  reportFails?: boolean;
}) {
  const reportAddress = "wahlcheck@stadt-land-klima.de";
  const messages: Array<{ to: string; subject: string; html: string; text?: string }> = [];
  const diagnostics: string[] = [];
  const blocked: string[] = [];
  const completed: string[] = [];
  const election = {
    id: 1,
    descriptor: "Landtagswahl & Klima\r\n2026",
    is_approved: true,
    is_public: options.published ?? false,
    has_been_public: !!(options.published || options.hiddenAgain),
    already_sent_mails:
      !options.interruptedInvitations && (options.kind === "thank_you" || options.kind === "reminder"),
    candidate_reminder_email_subject: "Erinnerung",
    candidate_reminder_email_template:
      '<!doctype html><html lang="de"><head><title>Erinnerung</title></head><body><p>{{personal_link}}</p></body></html>',
    candidate_thank_you_email_subject: "Vielen Dank",
    candidate_thank_you_email_template:
      '<!doctype html><html lang="de"><head><title>Danke</title></head><body><p>Vielen Dank!</p></body></html>',
    is_party_election: true,
    response_cutoff_date: "2026-12-20",
    candidate_email_subject: "Wahlcheck für {{candidate_name}}",
    candidate_email_template:
      '<!doctype html><html lang="de"><head><title>Wahlcheck</title></head><body><p>{{personal_link}}</p></body></html>',
  };
  const candidates = Array.from({ length: 42 }, (_, index) => {
    const id = index + 1;
    return {
      id,
      party: id === 1 ? "Gruene" : `Partei <${id}>`,
      email:
        options.addresses?.[index] ??
        (!options.healthy && id === 42 ? "invalid-address" : `partei-${id}@example.invalid`),
      has_answered: options.answered?.includes(id) ?? id === 1,
      access_token: `private-token-${id}`,
    };
  });
  let approvedDigest = "";
  const database = Object.assign(
    (table: string) => {
      let id = 0;
      let mailKind = "";
      const query = {
        leftJoin: () => query,
        where: (filter: { id?: number; mail_kind?: string }) => {
          if (table === "election_mail_deliveries") {
            mailKind = filter.mail_kind!;
            assert.deepEqual({ ...filter }, { election: 1, mail_kind: mailKind, delivery_state: "accepted" });
          }
          id = filter.id ?? 0;
          return query;
        },
        select: () => {
          if (table !== "election_mail_deliveries") return query;
          if (
            mailKind === "invitation" &&
            (options.kind === "thank_you" || options.kind === "reminder" || options.confirmed)
          )
            return (
              options.interruptedInvitations ??
              options.confirmed ??
              candidates.map(({ id, email }) => ({ candidate: String(id), recipient: email }))
            );
          return options.previousAccepted ? [{ candidate: "41", recipient: "partei-41@example.invalid" }] : [];
        },
        forShare: () => query,
        forUpdate: () => query,
        first: async () =>
          table === "candidate"
            ? candidates[id - 1]
            : table === "election_mail_approvals"
              ? { approval_digest: approvedDigest }
              : election,
        orderBy: () =>
          table === "election_mail_approvals"
            ? query
            : table === "questions"
              ? Array.from({ length: 7 }, (_, id) => ({ id }))
              : candidates,
      };
      return query;
    },
    { raw: () => "", transaction: async (run: (trx: unknown) => Promise<unknown>): Promise<unknown> => run(database) },
  );
  const operation = load<{
    default: {
      handler(
        input: unknown,
        context: unknown,
      ): Promise<{
        sentCount: number;
        failedCount: number;
        skippedCount: number;
        skipped: { id: number; message: string }[];
      }>;
    };
  }>(
    "election-check/src/send-candidate-mails/api.ts",
    {},
    {
      "../validationError.ts": validation,
      "../mail-governance.ts": {
        ...governance,
        blockRemainingDeliveries: async (_database: unknown, ids: string[]) => blocked.push(...ids),
        reserveDispatch: async (
          _database: unknown,
          { recipients, test, digest }: { recipients: Array<{ candidate: number }>; test: boolean; digest: string },
        ) => {
          options.effects?.push("reserve");
          approvedDigest = digest;
          return new Map(
            (options.alreadyReserved ? [] : recipients.filter(({ candidate }) => test || candidate !== 41)).map(
              ({ candidate }) => [String(candidate), String(candidate)],
            ),
          );
        },
        recordDispatchOutcome: async () => {},
      },
      "../../../shared/securityLogger.ts": {
        extensionLog: (_logger: unknown, _level: string, event: string) => diagnostics.push(event),
      },
    },
  );
  const result = await operation.default.handler(
    { election_id: election.id, test_mode: options.testMode, mail_type: options.kind },
    {
      database,
      logger: {},
      accountability: { user: "test-operator" },
      getSchema: async () => ({}),
      env: { FRONTEND_BASE_URL: "https://example.invalid", ELECTION_MAIL_DISABLED: options.disabled },
      services: {
        ItemsService: class {
          async readOne() {
            return election;
          }
          async updateOne(_id: number, patch: Record<string, unknown>) {
            options.effects?.push("complete");
            completed.push(...Object.keys(patch));
          }
        },
        AssetsService: class {},
        MailService: class {
          async send(message: (typeof messages)[number]) {
            options.effects?.push("send");
            messages.push(message);
            if (messages.length === 1) {
              if (options.changeAfterFirst === "answer") candidates[2]!.has_answered = true;
              if (options.changeAfterFirst === "address")
                candidates[2] = { ...candidates[2]!, email: "new@example.invalid" };
              if (options.changeAfterFirst === "approval") election.is_approved = false;
            }
            if (messages.length === options.publishAfter) election.is_public = election.has_been_public = true;
            const fail = message.to === reportAddress ? options.reportFails : options.candidateSendsFail;
            if (fail || (!options.healthy && message.to === "partei-40@example.invalid")) {
              throw new Error("SMTP failure");
            }
            return { accepted: true };
          }
        },
      },
    },
  );
  return { messages, report: messages.find(({ to }) => to === reportAddress), diagnostics, result, blocked, completed };
}

test("Wahlcheck rejects every mail action for duplicate election addresses before any reservation or handoff", async () => {
  const effects: string[] = [];
  for (const kind of ["invitation", "reminder", "thank_you"] as const) {
    for (const testMode of [false, true]) {
      await assert.rejects(
        dispatchElectionMails({
          kind,
          testMode,
          effects,
          addresses: [
            " Shared@Example.invalid ",
            "shared@example.invalid",
            "unique@example.invalid",
            "another@example.invalid",
            "ANOTHER@EXAMPLE.INVALID",
          ],
        }),
        (error: unknown) => {
          assert.ok(error instanceof validation.DuplicateRecipientsError);
          assert.equal(error.status, 422);
          assert.match(error.message, /korrigiere/);
          assert.doesNotMatch(error.message, /@|private-token/);
          assert.deepEqual(JSON.parse(JSON.stringify(error.duplicates)), [
            {
              email: "shared@example.invalid",
              candidates: [
                { id: 1, name: "Grüne" },
                { id: 2, name: "Partei <2>" },
              ],
            },
            {
              email: "another@example.invalid",
              candidates: [
                { id: 4, name: "Partei <4>" },
                { id: 5, name: "Partei <5>" },
              ],
            },
          ]);
          return true;
        },
      );
    }
  }
  await assert.rejects(
    dispatchElectionMails({
      kind: "thank_you",
      published: true,
      interruptedInvitations: [],
      effects,
      addresses: Array(42).fill("same@example.invalid"),
    }),
    (error: unknown) => {
      assert.ok(error instanceof validation.DuplicateRecipientsError);
      assert.equal(error.duplicates.length, 1);
      assert.equal(error.duplicates[0]!.candidates.length, 42);
      return true;
    },
  );
  assert.deepEqual(effects, []);
  const unique = await dispatchElectionMails({
    addresses: ["info+one@example.invalid", "info+two@example.invalid", "", "  "],
  });
  assert.equal(unique.messages[0]?.to, "info+one@example.invalid");
  assert.equal(unique.messages[1]?.to, "info+two@example.invalid");
});

test("Wahlcheck respects parsed and string stop settings, rechecks pending recipients and stops on revoked approval", async () => {
  for (const disabled of [true, "true", "invalid"])
    await assert.rejects(dispatchElectionMails({ disabled }), /deaktiviert/);
  for (const changeAfterFirst of ["answer", "address"] as const) {
    const { messages, blocked, completed } = await dispatchElectionMails({
      kind: "reminder",
      changeAfterFirst,
      disabled: false,
    });
    assert.deepEqual(blocked, ["3"]);
    assert.deepEqual(completed, []);
    assert.ok(messages.some((m) => m.to === "partei-4@example.invalid"));
    assert.ok(!messages.some((m) => m.to === "partei-3@example.invalid"));
  }
  const stopped = await dispatchElectionMails({ changeAfterFirst: "approval" });
  assert.equal(stopped.result.sentCount, 1);
  assert.deepEqual(stopped.completed, []);
  assert.deepEqual((await dispatchElectionMails({ kind: "reminder" })).completed, []);
  assert.deepEqual(
    (await dispatchElectionMails({ kind: "reminder", healthy: true, previousAccepted: true })).completed,
    ["already_sent_reminder_mails"],
  );
});

test("mixed mail results stay open, including prior uncertain handoffs and completed invitation flags", async () => {
  for (const kind of ["invitation", "reminder", "thank_you"] as const) {
    const mixed = await dispatchElectionMails({ kind, answered: [1, 40] });
    assert.ok(mixed.result.failedCount > 0 && mixed.result.sentCount > 0);
    assert.deepEqual(mixed.completed, []);
  }
  assert.deepEqual((await dispatchElectionMails({ healthy: true })).completed, []);
  assert.deepEqual((await dispatchElectionMails({ healthy: true, previousAccepted: true })).completed, [
    "already_sent_mails",
  ]);
  const changed = await dispatchElectionMails({
    kind: "thank_you",
    published: true,
    answered: [1, 2, 3],
    confirmed: [
      { candidate: "1", recipient: "partei-1@example.invalid" },
      { candidate: "2", recipient: "old@example.invalid" },
    ],
  });
  assert.equal(changed.result.sentCount, 1);
  assert.equal(changed.result.skippedCount, 2);
  assert.deepEqual(changed.completed, []);
  assert.deepEqual((await dispatchElectionMails({ kind: "thank_you", published: true, confirmed: [] })).messages, []);
});

test("Wahlcheck only sends real responder thank-yous after publication, including after hiding again", async () => {
  for (const state of [{ published: true }, { hiddenAgain: true }]) {
    for (const kind of ["invitation", "reminder", "thank_you"] as const) {
      for (const testMode of [true, false]) {
        if (kind === "thank_you" && !testMode) continue;
        await assert.rejects(dispatchElectionMails({ ...state, kind, testMode }), /Nach der Veröffentlichung/);
      }
    }
    const { messages, report } = await dispatchElectionMails({ ...state, kind: "thank_you" });
    assert.deepEqual(
      messages.map(({ to }) => to),
      ["partei-1@example.invalid"],
    );
    assert.equal(report, undefined);
    const duplicate = await dispatchElectionMails({ ...state, kind: "thank_you", alreadyReserved: true });
    assert.equal(duplicate.messages.length, 0);
  }
  assert.throws(() => governance.checkMailPublication(undefined, "invitation", false), /Nach der Veröffentlichung/);
});

test("Wahlcheck stops an invitation batch between recipients and omits the internal report", async () => {
  const { messages, result, blocked, diagnostics, completed } = await dispatchElectionMails({ publishAfter: 1 });
  assert.deepEqual(
    messages.map(({ to }) => to),
    ["partei-1@example.invalid"],
  );
  assert.equal(result.sentCount, 1);
  assert.equal(result.failedCount, 1); // The invalid address failed preflight.
  assert.deepEqual(
    blocked,
    Array.from({ length: 39 }, (_, i) => String(i + 2)),
  );
  assert.ok(diagnostics.includes("directus.election.mail_batch_stopped"));
  assert.deepEqual(completed, []);
  const interruptedInvitations = [{ candidate: "1", recipient: messages[0]!.to }];
  for (const state of [{ published: true }, { hiddenAgain: true }]) {
    const input = { ...state, kind: "thank_you" as const, interruptedInvitations };
    const thanks = await dispatchElectionMails(input);
    assert.deepEqual(
      thanks.messages.map(({ to }) => to),
      [messages[0]!.to],
    );
    assert.deepEqual(thanks.completed, ["already_sent_thank_you_mails"]);
    assert.equal((await dispatchElectionMails({ ...input, alreadyReserved: true })).messages.length, 0);
    const partial = await dispatchElectionMails({
      ...input,
      answered: [1, 2, 3],
      interruptedInvitations: [...interruptedInvitations, { candidate: "3", recipient: "old@example.invalid" }],
    });
    assert.equal(partial.result.sentCount, 1);
    assert.equal(partial.result.skippedCount, 2);
    assert.match(partial.result.skipped[0]!.message, /keine bestätigte Einladung/);
    assert.match(partial.result.skipped[1]!.message, /andere E-Mail-Adresse/);
    for (const entries of [[], [{ candidate: "1", recipient: "old@example.invalid" }]]) {
      const effects: string[] = [];
      const skipped = await dispatchElectionMails({ ...input, interruptedInvitations: entries, effects });
      assert.equal(skipped.result.skippedCount, 1);
      assert.deepEqual(effects, []);
    }
    await assert.rejects(dispatchElectionMails({ ...input, answered: [] }), /Antworten eingereicht/);
  }
  const noPending = await dispatchElectionMails({ kind: "reminder", interruptedInvitations });
  assert.equal(noPending.messages.length, 0);
  assert.deepEqual(noPending.completed, []);
  await assert.rejects(dispatchElectionMails({ kind: "thank_you", interruptedInvitations }), /Einladungs/);
});

test("reminders require per-address invitations even after a completed or interrupted batch", async () => {
  const receipts = [
    { candidate: "1", recipient: "partei-1@example.invalid" }, // answered
    { candidate: "2", recipient: "partei-2@example.invalid" },
    { candidate: "3", recipient: "old@example.invalid" },
  ];
  for (const proof of [{ confirmed: receipts }, { interruptedInvitations: receipts }]) {
    const run = await dispatchElectionMails({ kind: "reminder", healthy: true, ...proof });
    assert.equal(run.result.sentCount, 1);
    assert.equal(run.messages[0]?.to, "partei-2@example.invalid");
    assert.equal(run.result.skippedCount, 40);
    assert.match(run.result.skipped[0]!.message, /andere E-Mail-Adresse/);
    assert.match(run.result.skipped[1]!.message, /keine bestätigte Einladung/);
    assert.deepEqual(run.completed, []);
  }
});

test("an operator retry repairs a lost invitation flag only for a complete current ledger", async () => {
  const confirmed = Array.from({ length: 42 }, (_, i) => ({
    candidate: String(i + 1),
    recipient: `partei-${i + 1}@example.invalid`,
  }));
  for (const receipts of [
    confirmed,
    confirmed.slice(1),
    [...confirmed.slice(1), { candidate: "1", recipient: "other@example.invalid" }],
  ]) {
    const run = await dispatchElectionMails({ healthy: true, confirmed: receipts, alreadyReserved: true });
    assert.deepEqual(run.messages, []);
    assert.deepEqual(run.completed, receipts === confirmed ? ["already_sent_mails"] : []);
  }
});

test("Wahlcheck reports all 40 attempted deliveries once without sharing addresses or access links", async () => {
  const { messages, report, result } = await dispatchElectionMails({});
  assert.equal(messages.length, 41);
  assert.equal(result.sentCount, 39);
  assert.equal(result.failedCount, 2);
  assert.ok(report);
  assert.equal(messages.at(-1), report);
  assert.match(report.subject, /Landtagswahl & Klima 2026.*Einladungs-E-Mail/);
  assert.doesNotMatch(report.subject, /[\r\n]/);
  assert.equal((report.html.match(/<th scope="row"/g) ?? []).length, 40);
  assert.match(report.html, /Grüne<\/th><td>Vom Mailserver angenommen<\/td>/);
  assert.match(report.html, /Partei &lt;40&gt;<\/th><td>Versand nicht bestätigt<\/td>/);
  assert.match(report.text ?? "", /Grüne\tVom Mailserver angenommen/);
  for (const body of [report.html, report.text ?? ""]) {
    assert.match(body, /Mailer-Daemon/);
    assert.doesNotMatch(body, /@example\.invalid|private-token|#token=|Partei (<|&lt;)4[12]/);
  }
});

test("Wahlcheck skips reports for previews and duplicate batches and preserves results when reporting fails", async () => {
  const preview = await dispatchElectionMails({ testMode: true });
  assert.equal(preview.messages.length, 1);
  assert.match(preview.messages[0]!.html, /\/elections\/thesen\/preview/);
  assert.equal(preview.report, undefined);
  const duplicate = await dispatchElectionMails({ alreadyReserved: true });
  assert.equal(duplicate.messages.length, 0);

  const allUnconfirmed = await dispatchElectionMails({ candidateSendsFail: true });
  assert.equal(allUnconfirmed.result.sentCount, 0);
  assert.equal((allUnconfirmed.report?.html.match(/<td>Versand nicht bestätigt<\/td>/g) ?? []).length, 40);

  const failedReport = await dispatchElectionMails({ reportFails: true });
  assert.equal(failedReport.result.sentCount, 39);
  assert.equal(failedReport.result.failedCount, 2);
  assert.ok(failedReport.diagnostics.includes("directus.election.mail_report_failed"));
});

test("every maintained Directus extension has a strict source-complete compiler gate before bundling", () => {
  let packages = 0;
  let sources = 0;
  for (const name of readdirSync(extensions)) {
    const directory = new URL(`${name}/`, extensions);
    if (!existsSync(new URL("package.json", directory))) continue;
    packages++;
    const files = readdirSync(new URL("src/", directory), { recursive: true, encoding: "utf8" });
    const hasVue = files.some((file) => file.endsWith(".vue"));
    const pkg = JSON.parse(readFileSync(new URL("package.json", directory), "utf8"));
    assert.equal(pkg.scripts.typecheck, `${hasVue ? "vue-tsc" : "tsc"} --noEmit -p tsconfig.json`, name);
    assert.equal(pkg.scripts.prebuild, "npm run typecheck", name);
    assert.ok(pkg.devDependencies["@directus/types"], name);
    if (hasVue) assert.ok(pkg.devDependencies["vue-tsc"], name);
    const configFile = fileURLToPath(new URL("tsconfig.json", directory));
    const raw = ts.readConfigFile(configFile, ts.sys.readFile);
    assert.equal(raw.error, undefined, name);
    const config = ts.parseJsonConfigFileContent(
      raw.config,
      ts.sys,
      fileURLToPath(directory),
      undefined,
      configFile,
      undefined,
      [{ extension: ".vue", isMixedContent: true, scriptKind: ts.ScriptKind.Deferred }],
    );
    assert.deepEqual(config.errors, [], name);
    assert.equal(config.options.strict, true, name);
    assert.equal(config.options.noEmit, true, name);
    assert.equal(config.options.allowJs, false, name);
    for (const file of files) {
      if (!/\.(?:ts|tsx|vue|js|jsx|mjs|cjs)$/.test(file)) continue;
      assert.ok(!/\.(?:js|jsx|mjs|cjs)$/.test(file), `Unchecked extension source: ${name}/${file}`);
      assert.ok(
        config.fileNames.includes(fileURLToPath(new URL(`src/${file}`, directory))),
        `Omitted extension source: ${name}/${file}`,
      );
      if (file.endsWith(".vue")) {
        const { descriptor, errors } = compiler.parse(readFileSync(new URL(`src/${file}`, directory), "utf8"));
        assert.deepEqual(errors, [], `${name}/${file}`);
        for (const script of [descriptor.script, descriptor.scriptSetup])
          if (script) assert.equal(script.lang, "ts", `${name}/${file}`);
      }
      sources++;
    }
  }
  assert.equal(packages, 17);
  assert.ok(sources >= 62);
});

test("consent routes reject anonymous and shared access and require both current documents", async () => {
  const routes = new Map<string, Handler>();
  const versions = [
    { id: "terms", type: "terms_of_service", legal_text: "Terms", accepted: true },
    { id: "privacy", type: "data_protection", legal_text: "Privacy", accepted: false },
  ];
  const extension = load<{ default: { id: string; handler: (router: unknown, context: unknown) => void } }>(
    "consent-management/src/consent/endpoint/index.ts",
    {},
    {
      "../agreements.ts": {
        requiredTypes: versions.map((v) => v.type),
        agreementHash: () => "hash",
        currentAgreements: (_db: unknown, user: string) => {
          assert.equal(user, "fixture-user");
          return versions;
        },
      },
    },
  );
  assert.equal(extension.default.id, "consent");
  extension.default.handler(
    {
      get: (path: string, handler: Handler) => routes.set("GET " + path, handler),
      post: (path: string, handler: Handler) => routes.set("POST " + path, handler),
      delete: (path: string, handler: Handler) => routes.set("DELETE " + path, handler),
    },
    {},
  );
  assert.deepEqual([...routes.keys()].sort(), [
    "DELETE /newsletter/optout",
    "GET /newsletter",
    "GET /review",
    "GET /status",
    "POST /accept",
    "POST /newsletter",
    "POST /newsletter/website",
  ]);
  for (const [route, handler] of routes) {
    for (const accountability of [null, { user: "shared", share: "link" }]) {
      const reply = response();
      await handler({ accountability }, reply);
      assert.equal(reply.code, 401, route);
    }
  }
  for (const accepted of [false, true]) {
    versions[1]!.accepted = accepted;
    const reply = Object.assign(response(), { setHeader() {} });
    await routes.get("GET /status")!({ accountability: { user: "fixture-user" } }, reply);
    assert.equal(reply.code, 200);
    assert.equal((reply.body as { hasAccepted: boolean }).hasAccepted, accepted);
  }
  const reply = response();
  await routes.get("POST /accept")!(
    { accountability: { user: "fixture-user" }, is: () => true, body: { accepted: true } },
    reply,
  );
  assert.equal(reply.code, 400);
});

test("weekly rating report uses the extension database through the supported knex option", async () => {
  let run: (() => Promise<void>) | undefined;
  let options: Record<string, unknown> | undefined;
  const database = {};
  const schema = {};
  const extension = load<{ default: (registrar: unknown, context: unknown) => void }>(
    "hook-measure-rating-reports/src/index.ts",
    {
      process: {
        env: {
          SLK_ENV: "production",
          SLK_DEPLOYMENT_TARGET: "production",
          PUBLIC_URL: "https://www.stadt-land-klima.de/backend",
        },
      },
      console: {
        warn() {},
        error(message: unknown) {
          assert.fail(String(message));
        },
      },
    },
    {
      "./reportCsv": {
        stringifyRatingReport() {
          assert.fail("empty results must not create a report");
        },
      },
    },
  );
  extension.default(
    {
      schedule: (_cron: string, handler: () => Promise<void>) => {
        run = handler;
      },
    },
    {
      database,
      getSchema: async () => schema,
      services: {
        ItemsService: class {
          constructor(_collection: string, value: Record<string, unknown>) {
            options = value;
          }
          async readByQuery() {
            return [];
          }
        },
      },
    },
  );
  assert.ok(run);
  await run();
  assert.equal(options?.knex, database);
  assert.equal(options?.schema, schema);
  assert.equal(options?.database, undefined);
});

test("weekly rating reports never schedule or access services outside real production", () => {
  const production = {
    SLK_ENV: "production",
    SLK_DEPLOYMENT_TARGET: "production",
    PUBLIC_URL: "https://www.stadt-land-klima.de/backend",
  };
  const cases = [
    {},
    { ...production, SLK_ENV: "development" },
    { ...production, SLK_DEPLOYMENT_TARGET: "staging" },
    { ...production, SLK_DEPLOYMENT_TARGET: "future" },
    { ...production, SLK_DEPLOYMENT_TARGET: undefined },
    { ...production, PUBLIC_URL: "https://staging.stadt-land-klima.de/backend" },
    { ...production, SLK_DEPLOYMENT_TARGET: undefined, PUBLIC_URL: "https://staging.stadt-land-klima.de/backend" },
    { ...production, PUBLIC_URL: "https://stadt-land-klima.de.evil.example/backend" },
    { ...production, PUBLIC_URL: "http://stadt-land-klima.de/backend" },
    { ...production, PUBLIC_URL: "https://user@stadt-land-klima.de/backend" },
    { ...production, PUBLIC_URL: "https://stadt-land-klima.de:8443/backend" },
    { ...production, PUBLIC_URL: "invalid" },
    { ...production, REPORT_ENABLED: "false" },
    { ...production, REPORT_ENABLED: "true", SLK_DEPLOYMENT_TARGET: "staging" },
  ];
  for (const env of cases) {
    const extension = load<{ default: (registrar: unknown, context: unknown) => void }>(
      "hook-measure-rating-reports/src/index.ts",
      { process: { env } },
      { "./reportCsv": {} },
    );
    extension.default(
      {
        schedule() {
          assert.fail("A non-production report must not be scheduled");
        },
      },
      {
        get services() {
          return assert.fail("Disabled reporting must not access mail/data services");
        },
      },
    );
  }
});

test("weekly rating reports support both production hostnames and recheck before scheduled work", async () => {
  for (const hostname of ["stadt-land-klima.de", "www.stadt-land-klima.de"]) {
    const env = {
      SLK_ENV: "production",
      SLK_DEPLOYMENT_TARGET: "production",
      PUBLIC_URL: `https://${hostname}/backend`,
      REPORT_ENABLED: "true",
    };
    let run: (() => Promise<void>) | undefined;
    const extension = load<{ default: (registrar: unknown, context: unknown) => void }>(
      "hook-measure-rating-reports/src/index.ts",
      { process: { env } },
      { "./reportCsv": {} },
    );
    extension.default(
      {
        schedule(cron: string, handler: () => Promise<void>) {
          assert.equal(cron, "0 0 * * 0");
          run = handler;
        },
      },
      {
        services: {},
        getSchema() {
          assert.fail("Disabling a scheduled report must prevent data access and email");
        },
      },
    );
    assert.ok(run);
    env.REPORT_ENABLED = "false";
    await run();
  }
});

test("agreement bootstrap precedes Studio hydration and protects API routes even without the browser script", async () => {
  type Middleware = (req: unknown, res: unknown, next: () => void) => Promise<unknown>;
  type Registrar = (options: { app: { use: (handler: Middleware) => void } }) => void;
  let middleware!: Middleware;
  class Required extends Error {}
  let blocked = true;
  const extension = load<{ default: (registrar: unknown, context: unknown) => void }>(
    "consent-management/src/consent/hook/index.ts",
    {},
    {
      "../agreements.ts": {
        AgreementRequired: Required,
        assertAccess: async () => {
          if (blocked) throw new Required();
        },
      },
    },
  );
  extension.default(
    {
      filter() {},
      embed(position: string, html: string) {
        assert.equal(position, "head");
        assert.match(html, /src="\.\.\/consent\/studio\.js"/);
      },
      init(phase: string, register: Registrar) {
        if (phase === "routes.before")
          register({
            app: {
              use: (handler) => {
                middleware = handler;
              },
            },
          });
      },
    },
    {},
  );
  async function invoke(method: string, path: string) {
    const headers = new Map<string, string>();
    let continued = false;
    const reply = Object.assign(response(), {
      setHeader: (key: string, value: string) => headers.set(key, value),
      sendStatus(code: number) {
        reply.status(code);
      },
    });
    await middleware({ method, path }, reply, () => {
      continued = true;
    });
    return {
      continued,
      code: reply.code,
      required: headers.get("X-SLK-Agreement"),
      cache: headers.get("Cache-Control"),
    };
  }
  for (const [method, path] of [
    ["GET", "/consent/status"],
    ["GET", "/consent/review"],
    ["POST", "/auth/refresh"],
    ["POST", "/auth/logout"],
    ["POST", "/consent/accept"],
  ] as const) {
    assert.equal((await invoke(method, path)).continued, true);
  }
  for (const [method, path] of [
    ["GET", "/users/me"],
    ["POST", "/graphql"],
    ["GET", "/items/localteams"],
    ["POST", "/consent/newsletter"],
    ["POST", "/consent/status"],
  ] as const) {
    assert.deepEqual(await invoke(method, path), {
      continued: false,
      code: 403,
      required: "required",
      cache: "private, no-store",
    });
  }
  assert.deepEqual(await invoke("HEAD", "/consent/status"), {
    continued: false,
    code: 204,
    required: "required",
    cache: "private, no-store",
  });
  blocked = false;
  assert.equal((await invoke("HEAD", "/consent/status")).required, undefined);
  assert.equal((await invoke("GET", "/users/me")).continued, true);
});

test("consent hook gates Studio reads and writes, including administrator sessions, and leaves service identities alone", async () => {
  type Filter = (items: unknown, meta: { collection: string }, context: unknown) => Promise<unknown>;
  const filters = new Map<string, Filter>();
  const extension = load<{ default: (registrar: unknown, context: unknown) => void }>(
    "consent-management/src/consent/hook/index.ts",
  );
  extension.default(
    { filter: (event: string, handler: Filter) => filters.set(event, handler), init() {}, embed() {} },
    {},
  );
  assert.deepEqual([...filters.keys()].sort(), ["items.create", "items.delete", "items.read", "items.update"]);
  const items = { fixture: true };
  const meta = { collection: "ratings_measures" };
  const user = "fixture-user";
  for (const handler of filters.values()) {
    for (const accountability of [null, { user, app: false }, { user, app: true, admin: true }]) {
      assert.equal(await handler(items, meta, { accountability }), items);
    }
    for (const accountability of [
      { user, app: true },
      { user, app: true, admin: true, session: "studio" },
    ]) {
      const database = () => {
        throw new Error("agreement lookup");
      };
      await assert.rejects(handler(items, meta, { accountability, database }), /agreement lookup/);
    }
  }
});

test("Unsplash search handles query-bearing requests and rejects missing or malformed accountability", async () => {
  let handler: Handler | undefined;
  const extension = load<{ default: { handler: (router: unknown, context: unknown) => void } }>(
    "endpoint-unsplash/src/index.ts",
  );
  extension.default.handler(
    {
      get: (_path: string, value: Handler) => {
        handler = value;
      },
      post() {},
    },
    { env: { UNSPLASH_ACCESS_KEY: "fixture-key" }, logger: {} },
  );
  assert.ok(handler);
  for (const accountability of [undefined, null, {}, { user: 42 }, { user: "" }]) {
    const reply = response();
    await handler({ query: { q: ["forest"] }, accountability }, reply);
    assert.equal(reply.code, 401);
  }
  const reply = response();
  await handler({ query: { q: "  " }, accountability: { user: "fixture-user" } }, reply);
  assert.equal(reply.code, 400);
});

test("navigation color pickers receive Directus widths and the Blökkli palette", async () => {
  const { default: form } = load<{ default: import("../../../src/frontend/node_modules/vue/dist/vue.js").Component }>(
    "custom-slk-interfaces/src/navigation-editor/NavItemForm.vue",
    {},
    { vue },
  );
  const app = vue.createSSRApp(form, {
    buffer: { text_color: "#112233", text_color_dark: "#445566" },
    allowNoneLink: true,
    pageResults: [],
  });
  app.component("interface-select-icon", { render: () => null });
  // Studio reads width.startsWith("half") only when the palette is opened.
  type Picker = { value: string; width: string; presets: { name: string; color: string }[] };
  const pickers: Picker[] = [];
  app.component("interface-select-color", ({ value, width, presets }: Picker) => {
    pickers.push({ value, width, presets: structuredClone(presets) });
    return null;
  });
  await ssr.renderToString(app);
  const { default: themeDefault, ...colors } = BRAND_COLORS;
  const presets = Object.values(colors).map(({ label, hex }) => ({ name: label, color: hex }));
  assert.deepEqual(pickers, [
    { value: "#112233", width: "half", presets },
    { value: "#445566", width: "half", presets },
  ]);
});

test("rating radio choices render without an undefined block property and preserve native button states", async () => {
  const source = readFileSync(
    new URL("custom-slk-interfaces/src/images-as-radio-buttons/interface.vue", extensions),
    "utf8",
  );
  const { descriptor } = compiler.parse(source);
  const script = compiler.compileScript(descriptor, { id: "rating-radio", inlineTemplate: true });
  const module = { exports: { default: {} as import("../../../src/frontend/node_modules/vue/dist/vue.js").Component } };
  runInNewContext(
    ts.transpileModule(script.content, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    {
      module,
      exports: module.exports,
      require: (id: string) =>
        id === "vue"
          ? vue
          : id === "../directus-url"
            ? { directusUrl: () => "/assets" }
            : { default: () => ({ addTokenToURL: (url: string) => url }) },
    },
  );
  const app = vue.createSSRApp(module.exports.default, {
    field: "rating",
    value: "0",
    disabled: true,
    choices: [
      { value: "0", text: "Zero" },
      { value: "1", text: "One" },
    ],
  });
  app.provide("api", {});
  const warnings: string[] = [];
  app.config.warnHandler = (message) => warnings.push(message);
  const html = await ssr.renderToString(app);
  assert.match(html, /v-icon-radio block checked rating-0/);
  assert.match(html, /aria-pressed="true" disabled/);
  assert.match(html, /aria-pressed="false" disabled/);
  assert.deepEqual(warnings, []);
});

test("REST Insights panels preserve query permissions, variables, refresh and explicit failures without GraphQL", async () => {
  const mounted: Array<() => void> = [];
  const updated: Array<() => void> = [];
  const unmounted: Array<() => void> = [];
  const requests: Array<{ path: string; params: unknown; signal: AbortSignal }> = [];
  type Action = { name: string; args: unknown[]; after: (callback: () => void) => void };
  let onAction: (action: Action) => void = () => undefined;
  let deny = false;
  let unsubscribed = false;
  const native = {
    id: "metric",
    component: "native-metric",
    options: [{ field: "collection" }],
    query: (attrs: Record<string, unknown>) => ({
      collection: attrs.collection,
      query: { aggregate: { countDistinct: ["id"] }, filter: attrs.filter, limit: 1 },
    }),
  };
  const { createRestPanel } = load<{
    createRestPanel: (type: string) => {
      component: {
        setup: (
          props: object,
          context: { attrs: Record<string, unknown> },
        ) => () => { children: Array<{ type: string; props: { data: unknown } }> };
      };
    };
  }>(
    "community-activity/src/rest-panels/createRestPanel.ts",
    {
      AbortController,
      setTimeout: (callback: () => void) => {
        queueMicrotask(callback);
        return 0;
      },
    },
    {
      "@directus/extensions-sdk": {
        definePanel: (config: unknown) => config,
        useExtensions: () => ({ panels: vue.ref([native]) }),
        useStores: () => ({
          useInsightsStore: () => ({
            $onAction: (handler: typeof onAction) => {
              onAction = handler;
              return () => {
                unsubscribed = true;
              };
            },
          }),
        }),
        useApi: () => ({
          get: async (path: string, options: { params: unknown; signal: AbortSignal }) => {
            requests.push({ path, ...options });
            if (deny) throw new Error("Forbidden");
            return { data: { data: [{ countDistinct: { id: 7 } }] } };
          },
        }),
      },
      vue: {
        ...vue,
        onMounted: (callback: () => void) => mounted.push(callback),
        onUpdated: (callback: () => void) => updated.push(callback),
        onBeforeUnmount: (callback: () => void) => unmounted.push(callback),
        resolveComponent: (name: string) => name,
      },
    },
  );
  const attrs = {
    collection: "directus_users",
    editorialCount: false,
    dashboard: "dashboard-1",
    filter: { status: { _eq: "active" } },
  };
  const render = createRestPanel("metric").component.setup({}, { attrs });
  const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
  mounted.forEach((callback) => callback());
  await tick();
  assert.equal(requests[0]?.path, "/users");
  assert.deepEqual(requests[0]?.params, { aggregate: { countDistinct: ["id"] }, filter: attrs.filter, limit: 1 });
  assert.equal(render().children[0]?.type, "native-metric");
  assert.deepEqual(render().children[0]?.props.data, [{ countDistinct: { id: 7 } }]);
  // A resolved dashboard variable changes the REST filter, not a GraphQL batch.
  attrs.filter = { status: { _eq: "draft" } };
  updated.forEach((callback) => callback());
  await tick();
  assert.equal(requests.length, 2);
  assert.equal(requests[0]?.signal.aborted, true);
  deny = true;
  onAction({ name: "refresh", args: ["dashboard-1"], after: (callback) => callback() });
  await tick();
  assert.equal(render().children[0]?.type, "v-notice", "Denied reads cannot render a metric zero");
  deny = false;
  onAction({ name: "refresh", args: ["dashboard-1"], after: (callback) => callback() });
  await tick();
  assert.equal(render().children[0]?.type, "native-metric", "Native refresh retries a failed read");
  attrs.editorialCount = true;
  updated.forEach((callback) => callback());
  await tick();
  assert.equal(requests.at(-1)?.path, "/community-activity/editor-count");
  assert.equal(requests.at(-1)?.params, undefined, "No arbitrary filters on personal assignments");
  unmounted.forEach((callback) => callback());
  assert.equal(unsubscribed, true);
  assert.equal(requests.at(-1)?.signal.aborted, true);
});

test("Wahlcheck completion counter has no input maximum", () => {
  const field = new URL("../schema/fields/elections/wahlcheck_completion_count.yaml", extensions);
  const { meta } = frontend("yaml").parse(readFileSync(field, "utf8"));
  assert.equal(meta.readonly, true);
  assert.equal(meta.options.min, 0);
  // Directus treats an explicit null maximum as zero when comparing positive counts.
  assert.equal(Object.hasOwn(meta.options, "max"), false);
});

test("Wahlcheck categories constrain reads, mutations and profile escalation in checked YAML", () => {
  const yaml = frontend("yaml");
  const read = (path: string) => yaml.parse(readFileSync(new URL(`../${path}`, extensions), "utf8"));
  const policy = read("policies/WahlcheckAdmin.yaml");
  const permission = (collection: string, action: string) =>
    policy.permissions.find((entry: any) => entry.collection === collection && entry.action === action);
  const category = { is_localzero: { _eq: "$CURRENT_USER.is_localzero" } };
  for (const collection of ["elections", "questions", "candidate"]) {
    const scope = collection === "elections" ? category : { election: category };
    for (const action of ["read", "update"]) assert.deepEqual(permission(collection, action).permissions, scope);
  }
  assert.deepEqual(permission("answers", "read").permissions, {
    _and: [{ question: { election: category } }, { candidate: { election: category } }],
  });
  assert.deepEqual(permission("candidate", "delete").permissions._and, [
    { has_answered: { _eq: false } },
    { election: category },
  ]);
  assert.deepEqual(permission("questions", "delete").permissions._and, [
    { election: { response_cutoff_date: { _eq: null } } },
    { election: category },
  ]);
  for (const action of ["create", "update"]) {
    assert.deepEqual(permission("elections", action).validation, category);
    assert.ok(permission("elections", action).fields.includes("is_localzero"));
  }
  assert.deepEqual(permission("elections", "create").presets, { is_localzero: "$CURRENT_USER.is_localzero" });
  for (const collection of ["elections", "directus_users"]) {
    const field = read(`schema/fields/${collection}/is_localzero.yaml`);
    assert.equal(field.schema.default_value, false);
    assert.equal(field.schema.is_nullable, false);
    assert.equal(field.meta.translations.length, 3);
  }
  const own = read("policies/App-Zugriff-Minimum.yaml").permissions;
  assert.ok(
    own
      .find((entry: any) => entry.collection === "directus_users" && entry.action === "read")
      .fields.includes("is_localzero"),
  );
  for (const file of readdirSync(new URL("../policies/", extensions))) {
    const policy = read(`policies/${file}`);
    for (const entry of policy.permissions ?? []) {
      if (entry.collection !== "directus_users" || !["update", "create"].includes(entry.action)) continue;
      assert.ok(
        !entry.fields?.includes("is_localzero") && !entry.fields?.includes("*"),
        `${file}: category escalation`,
      );
    }
  }
});

test("Wahlcheck relation guards reject foreign and nested election writes and scope comments by readable questions", async () => {
  type Row = Record<string, any>;
  type Filter = (payload: Row, meta: Row, context: Row) => Promise<Row>;
  const filters = new Map<string, Filter>();
  let roleName = "WahlcheckAdmin";
  let questionIds = ["owned-question"];
  const database: any = () => ({
    whereIn() {
      return this;
    },
    where() {
      return this;
    },
    first: async () => (roleName === "WahlcheckAdmin" ? { id: "role" } : undefined),
  });
  const accountability = { user: "editor", role: "role", roles: ["role"], admin: false };
  const context = { database, schema: null, accountability };
  let reads = 0;
  class ItemsService {
    constructor(
      readonly collection: string,
      options: Row,
    ) {
      assert.equal(options.accountability, accountability);
      assert.equal(options.knex, database);
      assert.ok(options.schema);
    }
    async readOne(id: string) {
      reads++;
      if (id !== "owned-election") throw Object.assign(new Error("Forbidden"), { status: 403 });
      return { id };
    }
    async readByQuery(query: Row) {
      assert.equal(this.collection, "questions");
      assert.equal(query.limit, -1);
      return questionIds.map((id) => ({ id }));
    }
  }
  const hook = load<{ default: (register: Row, context: Row) => void }>(
    "election-check/src/category-access/index.ts",
    {},
    { "@directus/extensions-sdk": { defineHook: (handler: unknown) => handler } },
  );
  hook.default(
    { filter: (name: string, handler: Filter) => filters.set(name, handler), action() {} },
    {
      services: { ItemsService },
      getSchema: async () => ({ collections: {} }),
    },
  );
  for (const collection of ["candidate", "questions"]) {
    const create = filters.get("items.create")!;
    const update = filters.get("items.update")!;
    for (const handler of [create, update]) {
      await handler({ election: "owned-election" }, { collection }, context);
      for (const election of ["foreign-election", null, { id: "owned-election" }, { is_localzero: false }])
        await assert.rejects(handler({ election }, { collection }, context), { status: 403 });
    }
    await assert.rejects(create({}, { collection }, context), { status: 403 });
    const before = reads;
    await update({ title: "Unrelated edit" }, { collection }, context);
    await create({ election: "foreign-election" }, { collection }, { ...context, accountability: { admin: true } });
    await create({ election: "foreign-election" }, { collection }, { ...context, accountability: null });
    assert.equal(reads, before);
  }
  const query = { filter: { item: { _eq: "foreign-question" } }, limit: 10 };
  const comments = filters.get("comments.query")!;
  const scoped = await comments(query, {}, context);
  assert.deepEqual(JSON.parse(JSON.stringify(scoped)), {
    limit: 10,
    filter: { _and: [query.filter, { collection: { _eq: "questions" } }, { item: { _in: questionIds } }] },
  });
  questionIds = [];
  assert.deepEqual(JSON.parse(JSON.stringify((await comments({}, {}, context)).filter._and.at(-1))), {
    item: { _in: [] },
  });
  roleName = "LokalteamMitglied";
  assert.equal(await comments(query, {}, context), query);
});

test("contact notifications use checked server routing, keep legacy defaults and escape user HTML", async () => {
  const yaml = frontend("yaml");
  const flow = yaml.parse(readFileSync(new URL("../flows/notifyNewFeedback.yaml", extensions), "utf8"));
  const prepare = flow.operations.find((operation: { key: string }) => operation.key === flow.operation_key);
  const notification = flow.operations.find((operation: { key: string }) => operation.key === prepare.resolve_key);
  const copy = flow.operations.find((operation: { key: string }) => operation.key === "send_feedback_copy");
  const module = { exports: undefined as unknown as (data: unknown) => Promise<Record<string, string>> };
  runInNewContext(prepare.options.code, { module }, { timeout: 1000 });
  const expected = {
    legal: "legal",
    illegal_content: "legal",
    privacy_request: "legal",
    inaccuracy: "legal",
    bug: "info",
    suggestion: "info",
    other: "info",
    cooperation: "kooperationen",
    press: "presse",
    localteam: "community",
    thesis: "abschlussarbeiten",
  };
  const field = yaml.parse(readFileSync(new URL("../schema/fields/feedback/type.yaml", extensions), "utf8"));
  assert.deepEqual(
    field.meta.options.choices.map((choice: { value: string }) => choice.value).sort(),
    Object.keys(expected).sort(),
  );
  assert.deepEqual(
    field.meta.display_options.choices.map((choice: { value: string }) => choice.value).sort(),
    Object.keys(expected).sort(),
  );
  for (const [type, mailbox] of [
    ...Object.entries(expected),
    ["onboarding", "community"],
    ["localteam_join", "community"],
    ["unknown", "info"],
    ["__proto__", "info"],
    ["constructor", "info"],
  ]) {
    const prepared = await module.exports({
      $trigger: {
        payload: {
          type,
          recipient: "attacker@example.org",
          sender_name: '<img src=x onerror="alert(1)">',
          sender_contact: "person@example.org",
          title: "<b>Subject</b>",
          content: "<script>bad()</script>&",
          screenshot: "screenshot-canary",
        },
      },
    });
    assert.doesNotMatch(JSON.stringify(prepared), /screenshot-canary/);
    assert.equal(prepared.recipient, `${mailbox}@stadt-land-klima.de`, type);
    if (type === "illegal_content" || type === "privacy_request") {
      assert.match(prepared.content, /Vorgang in Directus/);
      assert.equal(prepared.sender_contact, "");
    } else assert.equal(prepared.content, "&lt;script&gt;bad()&lt;/script&gt;&amp;");
    assert.ok(!prepared.sender_name.includes("<"));
  }
  const prepareRecipient = async (notification_email: string) =>
    (await module.exports({ $trigger: { payload: { type: "localteam_join", notification_email } } })).recipient;
  assert.equal(await prepareRecipient("community+join@example.org"), "community+join@example.org");
  assert.equal(await prepareRecipient("one@example.org, two@example.org"), "community@stadt-land-klima.de");
  assert.deepEqual(notification.options.to, ["{{prepare_feedback_email.recipient}}"]);
  assert.equal(notification.resolve_key, "condition_send_copy");
  const condition = flow.operations.find((operation: { key: string }) => operation.key === notification.resolve_key);
  assert.equal(condition.options.filter.$trigger.payload.send_copy._eq, true);
  assert.equal(condition.resolve_key, copy.key);
  assert.deepEqual(copy.options.to, ["{{$trigger.payload.sender_contact}}"]);
  for (const mail of [notification, copy]) {
    assert.doesNotMatch(JSON.stringify(mail.options), /screenshot/);
    assert.ok(mail.options.body.includes("{{prepare_feedback_email.content}}"));
    assert.ok(!mail.options.body.includes("{{$trigger.payload."));
  }
});

test("feedback screenshots stay on private feedback records and outside general read permissions", () => {
  const yaml = frontend("yaml");
  const read = (file: string) => yaml.parse(readFileSync(new URL("../" + file + ".yaml", extensions), "utf8"));
  const field = read("schema/fields/feedback/screenshot");
  assert.equal(field.type, "text");
  assert.equal(field.meta.interface, "feedback-screenshot");
  assert.equal(field.meta.readonly, true);
  assert.equal(field.meta.searchable, false);
  const permissions = (name: string) =>
    read("policies/" + name).permissions.filter(
      (entry: { collection: string; action: string }) => entry.collection === "feedback" && entry.action === "read",
    );
  for (const policy of ["Read-Everything", "Frontend-Server", "Frontend-Public"]) {
    for (const entry of permissions(policy))
      assert(!entry.fields.some((key: string) => key === "*" || key === "screenshot"));
  }
  assert.deepEqual(permissions("Feedback-Manager")[0].permissions.type._nin, ["illegal_content", "privacy_request"]);
});

test("general and API rating readers cannot read private assessment drafts", () => {
  const yaml = frontend("yaml");
  for (const policy of ["Read-Everything", "API-StadtLandZahl", "Frontend-Server"]) {
    const entries = yaml.parse(
      readFileSync(new URL("../policies/" + policy + ".yaml", extensions), "utf8"),
    ).permissions;
    const ratings = entries.filter((entry: any) => entry.collection === "ratings_measures" && entry.action === "read");
    assert.ok(ratings.length);
    for (const entry of ratings) {
      assert.ok(entry.fields.includes("rating"));
      assert.ok(!entry.fields.includes("*") && !entry.fields.includes("assessment_draft"));
      if (policy === "Frontend-Server") assert.ok(entry.fields.includes("assessment_edited_at"));
    }
  }
});
