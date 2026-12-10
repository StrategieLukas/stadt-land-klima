import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { syncLocalteamMail } from "./localteam-mail.ts";

const first = "00000000-0000-4000-8000-000000000001";
const second = "00000000-0000-4000-8000-000000000002";
const third = "00000000-0000-4000-8000-000000000003";
const cms = "https://cms.example.org";
const env = {
  SLK_LOCALTEAM_DIRECTUS_URL: cms,
  SLK_LOCALTEAM_DIRECTUS_TOKEN: "localteam-token",
  SLK_STALWART_URL: "https://mail.example.org",
  SLK_STALWART_TOKEN: "stalwart-token",
};

type Team = { id: string; slug: string | null; admin_id: { email: string; status: string } | null };
type MailingList = {
  name: string;
  domainId: string;
  description?: string;
  aliases?: Record<string, { name: string; domainId: string }>;
  recipients?: Record<string, boolean>;
};
type Changes = { create?: Record<string, MailingList>; update?: Record<string, MailingList>; destroy?: string[] };

function fixture(t: TestContext) {
  const teams: Team[] = [{ id: first, slug: "koeln", admin_id: { email: "admin@example.net", status: "active" } }];
  const lists = new Map<string, MailingList>();
  const writes: Changes[] = [];
  const options = { incomplete: false, rejectRetirement: false, skipInventory: false };
  const offsets: number[] = [];
  t.mock.method(globalThis, "fetch", async (input: URL, init: RequestInit) => {
    const headers = new Headers(init.headers);
    assert.equal(init.redirect, "error");
    if (input.origin === cms) {
      assert.equal(headers.get("authorization"), "Bearer localteam-token");
      assert.equal(input.pathname, "/items/localteams");
      assert.equal(input.searchParams.get("fields"), "id,slug,admin_id.email,admin_id.status");
      assert.equal(input.searchParams.get("filter[status][_in]"), "draft,published");
      assert.equal(input.searchParams.get("sort"), "id");
      const byId = input.searchParams.get("filter[id][_eq]");
      if (byId) return Response.json({ data: teams.filter(({ id }) => id === byId) });
      const offset = Number(input.searchParams.get("offset"));
      offsets.push(offset);
      if (options.incomplete && offset) return new Response(null, { status: 503 });
      return Response.json({ data: options.skipInventory ? [] : teams.slice(offset, offset + 1) });
    }
    assert.equal(input.href, "https://mail.example.org/jmap/");
    assert.equal(headers.get("authorization"), "Bearer stalwart-token");
    const [[method, args, callId]] = JSON.parse(String(init.body)).methodCalls as [[string, Changes, string]];
    let response: object;
    if (method === "x:Domain/get") {
      response = {
        list: [
          { id: "slk", name: "stadt-land-klima.de" },
          { id: "staging", name: "staging.example.org" },
        ],
        notFound: [],
      };
    } else if (method === "x:MailingList/get") {
      response = { list: [...lists].map(([id, list]) => ({ id, ...list })), notFound: [] };
    } else {
      assert.equal(method, "x:MailingList/set");
      writes.push(args);
      const created = Object.fromEntries(
        Object.entries(args.create ?? {}).map(([key, list]) => {
          const id = `id-${list.name}`;
          lists.set(id, list);
          return [key, { id }];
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
  return { teams, lists, writes, options, offsets };
}

test("localteam aliases reconcile one active admin across pages, updates and retirement", async (t) => {
  const { teams, lists, writes, options, offsets } = fixture(t);
  teams.push(
    { id: second, slug: null, admin_id: { email: "other-admin@example.net", status: "active" } },
    { id: third, slug: "unassigned", admin_id: null },
  );
  const fallbackSlug = `localteam-${second}`;
  lists.set("other-domain", { name: "koeln", domainId: "staging", description: `SLK localteam ${first}` });
  const initial = [
    { key: "koeln", change: "create" },
    { key: fallbackSlug, change: "create" },
    { key: "unassigned", change: "unavailable" },
  ];
  assert.deepEqual(await syncLocalteamMail("plan", env), initial);
  assert.deepEqual(offsets, [0, 1, 2, 3]);
  assert.equal(writes.length, 0);
  assert.deepEqual(await syncLocalteamMail("apply", env), initial);
  assert.deepEqual(lists.get("id-koeln"), {
    name: "koeln",
    domainId: "slk",
    description: `SLK localteam ${first}`,
    aliases: {},
    recipients: { "admin@example.net": true },
  });
  assert.deepEqual(lists.get(`id-${fallbackSlug}`)?.recipients, { "other-admin@example.net": true });
  assert.equal((await syncLocalteamMail("apply", env))[0]?.change, "unchanged");
  assert.equal(writes.length, 1);
  options.skipInventory = true;
  await assert.rejects(syncLocalteamMail("apply", env), /localteam changed during the mail inventory/);
  assert.equal(writes.length, 1);
  options.skipInventory = false;

  teams[0]!.admin_id = { email: "new-admin@example.net", status: "active" };
  assert.equal((await syncLocalteamMail("apply", env))[0]?.change, "update");
  assert.deepEqual(lists.get("id-koeln")?.recipients, { "new-admin@example.net": true });
  teams[0]!.admin_id.status = "suspended";
  teams.splice(1, 1); // An archived team's row is no longer returned by the Directus query.
  lists.set("unmanaged", { name: "community", domainId: "slk", description: `SLK Authentik group ${first}` });
  lists.set("manual", { name: "manual", domainId: "slk", description: "SLK localteam operator notes" });
  options.incomplete = true;
  await assert.rejects(syncLocalteamMail("apply", env), /inventory failed with HTTP 503/);
  assert.equal(writes.length, 2);
  options.incomplete = false;
  assert.deepEqual((await syncLocalteamMail("plan", env)).slice(0, 2), [
    { key: "koeln", change: "retire" },
    { key: fallbackSlug, change: "retire" },
  ]);
  options.rejectRetirement = true;
  await assert.rejects(syncLocalteamMail("apply", env), /rejected one or more list retirements/);
  options.rejectRetirement = false;
  await syncLocalteamMail("apply", env);
  assert.deepEqual(writes.at(-1), { destroy: ["id-koeln", `id-${fallbackSlug}`] });
  assert.deepEqual([...lists.keys()], ["other-domain", "unmanaged", "manual"]);
});

test("localteam aliases reject claimed addresses and direct or indirect forwarding loops", async (t) => {
  const { teams, lists, writes } = fixture(t);
  lists.set("occupied", {
    name: "existing",
    domainId: "slk",
    aliases: { "0": { name: "KOELN", domainId: "slk" } },
  });
  await assert.rejects(syncLocalteamMail("apply", env), /Stalwart address conflict for koeln/);
  lists.clear();
  teams[0]!.admin_id!.email = "KOELN@stadt-land-klima.de";
  await assert.rejects(syncLocalteamMail("apply", env), /Forwarding loop/);
  teams[0]!.admin_id!.email = "existing@stadt-land-klima.de";
  lists.set("occupied", {
    name: "existing",
    domainId: "slk",
    recipients: { "koeln@stadt-land-klima.de": true },
  });
  await assert.rejects(syncLocalteamMail("apply", env), /Forwarding loop/);
  assert.equal(writes.length, 0);
});
