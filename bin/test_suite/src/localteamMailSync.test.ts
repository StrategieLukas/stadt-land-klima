import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import {
  localteamMailMarker,
  reconcileMailLists,
  type ForwardingList,
} from "../../../src/frontend/shared/stalwartMailingLists.ts";
import {
  buildLocalteamLists,
  createSyncRunner,
  mailSyncConfig,
  type TeamRow,
} from "../../../src/directus/extensions/hook-localteam-mail-sync/src/localteamLists.ts";
import {
  DAILY_REPAIR,
  registerLocalteamMailSync,
  type HookContext,
  type HookRegistrar,
} from "../../../src/directus/extensions/hook-localteam-mail-sync/src/register.ts";

const first = "00000000-0000-4000-8000-000000000001";
const second = "00000000-0000-4000-8000-000000000002";
const third = "00000000-0000-4000-8000-000000000003";
const domain = "stadt-land-klima.de";
const stalwart = { origin: "https://mail.example.org", token: "stalwart-token" };
const access = { SLK_STALWART_URL: stalwart.origin, SLK_STALWART_TOKEN: stalwart.token };
const production = {
  SLK_ENV: "production",
  SLK_DEPLOYMENT_TARGET: "production",
  PUBLIC_URL: "https://stadt-land-klima.de",
};
// Staging runs the production profile on restored production data.
const staging = { ...production, SLK_DEPLOYMENT_TARGET: "staging", PUBLIC_URL: "https://staging.example.org" };

type MailingList = {
  name: string;
  domainId: string;
  description?: string;
  aliases?: Record<string, { name: string; domainId: string; enable?: boolean }>;
  recipients?: Record<string, boolean>;
};
type Changes = { create?: Record<string, MailingList>; update?: Record<string, MailingList>; destroy?: string[] };

type Row = TeamRow & { members?: string[] };
function team(id: string, slug: string | null, overrides: Partial<Row> = {}): Row {
  return {
    id,
    slug,
    status: "published",
    previous_slugs: null,
    admin_email: `admin-${slug ?? "none"}@example.net`,
    admin_status: "active",
    ...overrides,
  };
}

function fakeStalwart(t: TestContext) {
  const lists = new Map<string, MailingList>();
  const writes: Changes[] = [];
  const options = { rejectRetirement: false, reads: 0 };
  t.mock.method(globalThis, "fetch", async (input: URL, init: RequestInit) => {
    assert.equal(input.href, "https://mail.example.org/jmap/");
    assert.equal(init.redirect, "error");
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer stalwart-token");
    const [[method, args, callId]] = JSON.parse(String(init.body)).methodCalls as [[string, Changes, string]];
    let response: object;
    if (method === "x:Domain/get") {
      response = {
        list: [
          { id: "slk", name: domain },
          { id: "staging", name: "staging.example.org" },
        ],
        notFound: [],
      };
    } else if (method === "x:MailingList/get") {
      options.reads++;
      response = { list: [...lists].map(([id, list]) => ({ id, ...list })), notFound: [] };
    } else {
      assert.equal(method, "x:MailingList/set");
      writes.push(args);
      const created = Object.fromEntries(
        Object.entries(args.create ?? {}).map(([key, list]) => {
          lists.set(`id-${list.name}`, list);
          return [key, { id: `id-${list.name}` }];
        }),
      );
      const updated = Object.fromEntries(
        Object.entries(args.update ?? {}).map(([id, list]) => {
          assert(lists.has(id));
          lists.set(id, list);
          return [id, null];
        }),
      );
      const destroyed = options.rejectRetirement ? [] : (args.destroy ?? []).filter((id) => lists.delete(id));
      response = { created, updated, destroyed };
    }
    return Response.json({ methodResponses: [[method, response, callId]] });
  });
  return { lists, writes, options };
}

test("localteam lists keep draft and published teams, always include the admin and add opted-in members", () => {
  const { lists, unavailable } = buildLocalteamLists(
    [
      team(first, "Koeln", { previous_slugs: ["koeln-alt", "KOELN", "bad slug!"] }),
      team(second, null, { status: "draft", admin_status: "suspended" }),
      team(third, "archiv", { status: "archived" }),
    ],
    [
      { localteam_id: first, email: "Member@Example.net" },
      { localteam_id: first, email: "admin-koeln@example.net" },
      { localteam_id: first, email: "not an address" },
      { localteam_id: third, email: "member@example.net" },
    ],
    domain,
  );
  assert.deepEqual(lists, [
    {
      id: first,
      key: "koeln",
      address: `koeln@${domain}`,
      aliases: [`koeln-alt@${domain}`],
      recipients: ["admin-koeln@example.net", "member@example.net"],
    },
  ]);
  // A draft team without an active admin or opted-in member has nobody to deliver to.
  assert.deepEqual(unavailable, [{ id: second, key: `localteam-${second}` }]);
  assert.throws(() => buildLocalteamLists([team("not-a-uuid", "x")], [], domain), /Invalid localteam record/);
});

test("localteam reconcile creates, renames with aliases, retires archived teams and isolates conflicts", async (t) => {
  const { lists, writes, options } = fakeStalwart(t);
  const koeln: ForwardingList = {
    id: first,
    key: "koeln",
    address: `koeln@${domain}`,
    aliases: [],
    recipients: ["admin@example.net"],
  };
  const bonn: ForwardingList = { ...koeln, id: second, key: "bonn", address: `bonn@${domain}` };
  const scope = { domain };
  const sync = (action: "plan" | "apply", desired: ForwardingList[]) =>
    reconcileMailLists(action, desired, localteamMailMarker, stalwart, scope);

  assert.deepEqual(await sync("plan", [koeln, bonn]), [
    { id: first, key: "koeln", change: "create" },
    { id: second, key: "bonn", change: "create" },
  ]);
  assert.equal(writes.length, 0);
  await sync("apply", [koeln, bonn]);
  assert.deepEqual(lists.get("id-koeln"), {
    name: "koeln",
    domainId: "slk",
    description: `SLK localteam ${first}`,
    aliases: {},
    recipients: { "admin@example.net": true },
  });
  assert.equal((await sync("apply", [koeln, bonn]))[0]?.change, "unchanged");
  assert.equal(writes.length, 1);

  // Renaming keeps the former address as an alias on the same list.
  const renamed = { ...koeln, key: "koeln-stadt", address: `koeln-stadt@${domain}`, aliases: [`koeln@${domain}`] };
  assert.deepEqual((await sync("apply", [renamed, bonn]))[0], { id: first, key: "koeln-stadt", change: "update" });
  assert.deepEqual(lists.get("id-koeln")?.aliases, { "0": { name: "koeln", domainId: "slk", enable: true } });

  // An address held by a list the sync does not own blocks only that team.
  lists.set("unmanaged", { name: "community", domainId: "slk", description: "SLK Authentik group x" });
  const clash = { ...bonn, address: `community@${domain}`, recipients: ["new@example.net"] };
  const results = await sync("apply", [renamed, clash]);
  assert.deepEqual(results, [
    { id: first, key: "koeln-stadt", change: "unchanged" },
    { id: second, key: "bonn", change: "conflict" },
  ]);
  assert.deepEqual(lists.get("id-bonn")?.recipients, { "admin@example.net": true });

  // Forwarding into the team's own address is a loop; the team keeps its current list.
  const loop = { ...renamed, recipients: [`koeln@${domain}`] };
  assert.equal((await sync("plan", [loop, bonn]))[0]?.change, "conflict");

  // Archived teams are absent from the snapshot: their tagged lists retire, others stay untouched.
  lists.set("other-domain", { name: "koeln", domainId: "staging", description: `SLK localteam ${first}` });
  lists.set("manual", { name: "manual", domainId: "slk", description: "SLK localteam operator notes" });
  assert.deepEqual((await sync("plan", [bonn]))[0], { id: first, key: "koeln-stadt", change: "retire" });
  options.rejectRetirement = true;
  await assert.rejects(sync("apply", [bonn]), /rejected one or more list retirements/);
  options.rejectRetirement = false;
  await sync("apply", [bonn]);
  assert.deepEqual(writes.at(-1), { destroy: ["id-koeln"] });
  assert.deepEqual([...lists.keys()].sort(), ["id-bonn", "manual", "other-domain", "unmanaged"]);
  assert.ok(options.reads > 0);
});

test("the sync runner coalesces a burst of triggers into one follow-up run", async () => {
  let runs = 0;
  let release: () => void = () => {};
  const runner = createSyncRunner(
    async () => {
      runs++;
      if (runs === 1) await new Promise<void>((resolve) => (release = resolve));
    },
    (error) => assert.fail(String(error)),
  );
  const pending = runner.request();
  for (let index = 0; index < 5; index++) void runner.request();
  release();
  await pending;
  assert.equal(runs, 2);
  await runner.request();
  assert.equal(runs, 3);
});

test("localteam mail sync stays off without explicit mode and complete Stalwart configuration", () => {
  assert.equal(mailSyncConfig({}).mode, "off");
  assert.equal(mailSyncConfig({ SLK_LOCALTEAM_MAIL_SYNC: "yes" }).mode, "off");
  assert.throws(() => mailSyncConfig({ SLK_LOCALTEAM_MAIL_SYNC: "apply" }), /SLK_STALWART_URL/);
  assert.deepEqual(
    mailSyncConfig({
      ...access,
      SLK_LOCALTEAM_MAIL_SYNC: "Plan",
      SLK_LOCALTEAM_MAIL_DOMAIN: "Staging.Example.org",
    }),
    {
      mode: "plan",
      guard: null,
      origin: stalwart.origin,
      token: stalwart.token,
      domain: "staging.example.org",
      production: false,
      testRecipient: null,
    },
  );
});

test("only real production may write the production domain; elsewhere apply needs a test inbox", () => {
  const apply = { ...access, SLK_LOCALTEAM_MAIL_SYNC: "apply" };
  const resolve = (env: Record<string, unknown>) => {
    const { mode, guard, production: real, testRecipient } = mailSyncConfig(env);
    return { mode, guard, production: real, testRecipient };
  };
  assert.deepEqual(resolve({ ...apply, ...production }), {
    mode: "apply",
    guard: null,
    production: true,
    testRecipient: null,
  });
  // Every production signal is required; a missing or different one fails closed.
  for (const variant of [
    { SLK_ENV: "development" },
    { SLK_DEPLOYMENT_TARGET: "staging" },
    { SLK_DEPLOYMENT_TARGET: undefined },
    { PUBLIC_URL: "https://staging.stadt-land-klima.de" },
    { PUBLIC_URL: "http://stadt-land-klima.de" },
    { PUBLIC_URL: "https://stadt-land-klima.de:8443" },
    { PUBLIC_URL: "not a url" },
  ])
    assert.deepEqual(resolve({ ...apply, ...production, ...variant }), {
      mode: "plan",
      guard: "production-domain",
      production: false,
      testRecipient: null,
    });
  // A test inbox on staging still never writes the production domain.
  assert.deepEqual(resolve({ ...apply, ...staging, SLK_LOCALTEAM_MAIL_TEST_RECIPIENT: "Inbox@Example.org" }), {
    mode: "plan",
    guard: "production-domain",
    production: false,
    testRecipient: "inbox@example.org",
  });
  const stagingDomain = { ...apply, ...staging, SLK_LOCALTEAM_MAIL_DOMAIN: "staging.example.org" };
  assert.deepEqual(resolve(stagingDomain), {
    mode: "plan",
    guard: "test-recipient-missing",
    production: false,
    testRecipient: null,
  });
  assert.deepEqual(resolve({ ...stagingDomain, SLK_LOCALTEAM_MAIL_TEST_RECIPIENT: "inbox@example.org" }), {
    mode: "apply",
    guard: null,
    production: false,
    testRecipient: "inbox@example.org",
  });
  // Plan is read-only, so it needs no guard anywhere.
  assert.equal(resolve({ ...access, ...staging, SLK_LOCALTEAM_MAIL_SYNC: "plan" }).guard, null);
  assert.throws(
    () => mailSyncConfig({ ...stagingDomain, SLK_LOCALTEAM_MAIL_TEST_RECIPIENT: "not an address" }),
    /Invalid mail address/,
  );
  assert.throws(
    () => mailSyncConfig({ ...apply, ...production, SLK_LOCALTEAM_MAIL_TEST_RECIPIENT: "inbox@example.org" }),
    /must not redirect/,
  );
});

function fakeDatabase(rows: Row[]) {
  return ((table: string) => {
    const where: Record<string, unknown> = {};
    const result = () => {
      if (table === "localteams as team") return rows.map(({ members: _members, ...row }) => row);
      if (table === "junction_directus_users_localteams as membership")
        return rows.flatMap((row) => (row.members ?? []).map((email) => ({ localteam_id: row.id, email })));
      return rows.filter((row) => where.id === undefined || row.id === where.id);
    };
    const builder = {
      leftJoin: () => builder,
      join: () => builder,
      select: () => builder,
      orderBy: () => builder,
      whereNotNull: () => builder,
      where: (condition: unknown) => {
        if (typeof condition === "object" && condition) Object.assign(where, condition);
        return builder;
      },
      first: async () => result()[0],
      then: (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) =>
        Promise.resolve(result()).then(resolve, reject),
    };
    return builder;
  }) as unknown as HookContext["database"];
}

function register(env: Record<string, unknown>, rows: Row[]) {
  const filters = new Map<string, (payload: unknown, meta: Record<string, unknown>) => Promise<unknown>>();
  const actions = new Map<string, (meta: Record<string, unknown>) => void>();
  const schedules: string[] = [];
  const records: Record<string, unknown>[] = [];
  const logger = Object.fromEntries(
    ["info", "warn", "error"].map((level) => [level, (record: Record<string, unknown>) => records.push(record)]),
  );
  const registrar = {
    filter: (event: string, handler: never) => filters.set(event, handler),
    action: (event: string, handler: never) => actions.set(event, handler),
    schedule: (cron: string) => schedules.push(cron),
  } as unknown as HookRegistrar;
  const runner = registerLocalteamMailSync(registrar, { database: fakeDatabase(rows), env, logger });
  return { filters, actions, schedules, records, runner };
}

test("Directus triggers reconcile localteam lists on relevant changes and a daily repair", async (t) => {
  const { lists, writes } = fakeStalwart(t);
  const rows: Row[] = [team(first, "koeln", { members: ["member@example.net"] }), team(second, "bonn")];
  const env = { ...access, ...production, SLK_LOCALTEAM_MAIL_SYNC: "apply" };

  const off = register({}, rows);
  assert.deepEqual([...off.filters.keys()], ["localteams.items.create", "localteams.items.update"]);
  assert.equal(off.actions.size, 0);
  assert.equal(off.schedules.length, 0);

  const { actions, schedules, records, runner } = register(env, rows);
  assert.deepEqual(
    [...actions.keys()],
    [
      "localteams.items.create",
      "localteams.items.update",
      "localteams.items.delete",
      "junction_directus_users_localteams.items.create",
      "junction_directus_users_localteams.items.update",
      "junction_directus_users_localteams.items.delete",
      "users.create",
      "users.update",
      "users.delete",
    ],
  );
  assert.deepEqual(schedules, [DAILY_REPAIR]);

  actions.get("localteams.items.update")!({ payload: { public_contact: "x" } });
  actions.get("users.update")!({ payload: { last_page: "/content" } });
  await runner!.request();
  assert.equal(writes.length, 1);
  assert.deepEqual(lists.get("id-koeln")?.recipients, { "admin-koeln@example.net": true, "member@example.net": true });

  rows[0]!.status = "archived";
  actions.get("localteams.items.update")!({ payload: { status: "archived" } });
  await runner!.request();
  assert.equal(lists.has("id-koeln"), false);
  assert.equal(lists.has("id-bonn"), true);
  // Logs carry team IDs and change kinds, never forwarding addresses.
  assert.ok(records.some((record) => record.event === "app.localteam-mail-sync.retire"));
  assert.doesNotMatch(JSON.stringify(records), /@/);
});

test("slug changes keep former addresses as aliases and never hand them to another team", async () => {
  const rows: Row[] = [team(first, "koeln"), team(second, "bonn", { previous_slugs: ["beuel"] })];
  const { filters } = register({}, rows);
  const update = filters.get("localteams.items.update")!;
  const create = filters.get("localteams.items.create")!;

  assert.deepEqual(await update({ slug: "Koeln-Stadt" }, { keys: [first] }), {
    slug: "koeln-stadt",
    previous_slugs: ["koeln"],
  });
  rows[0]!.slug = "koeln-stadt";
  rows[0]!.previous_slugs = ["koeln"];
  assert.deepEqual(await update({ slug: "koeln" }, { keys: [first] }), {
    slug: "koeln",
    previous_slugs: ["koeln-stadt"],
  });
  await assert.rejects(update({ slug: "beuel" }, { keys: [first] }), { code: "LOCALTEAM_SLUG_RESERVED" });
  await assert.rejects(update({ slug: "bonn" }, { keys: [first] }), { code: "LOCALTEAM_SLUG_RESERVED" });
  await assert.rejects(update({ slug: null }, { keys: [first, second] }), { code: "LOCALTEAM_SLUG_RESERVED" });
  await assert.rejects(create({ slug: "beuel" }, {}), { code: "LOCALTEAM_SLUG_RESERVED" });
  assert.deepEqual(await update({ public_contact: "x" }, { keys: [first, second] }), { public_contact: "x" });
});

test("staging plans production-domain changes read-only and delivers test-domain lists only to the test inbox", async (t) => {
  const { lists, writes, options } = fakeStalwart(t);
  const rows: Row[] = [team(first, "koeln", { members: ["member@example.net"] }), team(second, "bonn")];
  const apply = { ...access, ...staging, SLK_LOCALTEAM_MAIL_SYNC: "apply" };

  const guarded = register(apply, rows);
  await guarded.runner!.request();
  assert.equal(options.reads, 1);
  assert.equal(writes.length, 0);
  assert.ok(guarded.records.some(({ event }) => event === "app.localteam-mail-sync.guarded.production-domain"));
  assert.ok(guarded.records.some(({ event }) => event === "app.localteam-mail-sync.create"));

  const stagingDomain = { ...apply, SLK_LOCALTEAM_MAIL_DOMAIN: "staging.example.org" };
  const withoutInbox = register(stagingDomain, rows);
  await withoutInbox.runner!.request();
  assert.equal(writes.length, 0);
  assert.ok(
    withoutInbox.records.some(({ event }) => event === "app.localteam-mail-sync.guarded.test-recipient-missing"),
  );

  const inbox = register({ ...stagingDomain, SLK_LOCALTEAM_MAIL_TEST_RECIPIENT: "inbox@example.org" }, rows);
  await inbox.runner!.request();
  assert.equal(writes.length, 1);
  assert.deepEqual(
    [...lists.values()].map(({ name, domainId, recipients }) => ({ name, domainId, recipients })),
    [
      { name: "koeln", domainId: "staging", recipients: { "inbox@example.org": true } },
      { name: "bonn", domainId: "staging", recipients: { "inbox@example.org": true } },
    ],
  );
  assert.ok(inbox.records.some(({ event }) => event === "app.localteam-mail-sync.test-inbox"));
  assert.doesNotMatch(JSON.stringify(inbox.records), /@/);

  // Production refuses a test inbox instead of diverting real team mail.
  const misconfigured = register(
    {
      ...access,
      ...production,
      SLK_LOCALTEAM_MAIL_SYNC: "apply",
      SLK_LOCALTEAM_MAIL_TEST_RECIPIENT: "inbox@example.org",
    },
    rows,
  );
  assert.equal(misconfigured.runner, undefined);
  assert.equal(misconfigured.actions.size, 0);
  assert.ok(misconfigured.records.some(({ event }) => event === "app.localteam-mail-sync.configuration.failed"));
});
