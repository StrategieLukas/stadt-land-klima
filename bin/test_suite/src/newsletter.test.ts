import assert from "node:assert/strict";
import { test } from "node:test";
import { listmonk } from "../../../src/directus/extensions/consent-management/src/consent/endpoint/listmonk.ts";
import { registerNewsletter } from "../../../src/directus/extensions/consent-management/src/consent/endpoint/newsletter.ts";
import { withLogContext } from "../../../src/directus/extensions/shared/securityLogger.ts";

const env = {
  LISTMONK_ENDPOINT: "https://provider.invalid/",
  LISTMONK_LIST_ID: "7",
  LISTMONK_API_USERNAME: "fixture",
  LISTMONK_API_TOKEN: "private-token",
};
const email = "test+tag@example.org";
const list = { id: 7, uuid: "a5963c23-1d3e-4128-b337-f7ee81b0ea86", type: "public", status: "active", optin: "double" };
const membership = (subscription_status: string, id = 7) => ({ id, subscription_status, optin: "double" });
const pending = membership("unconfirmed");
const confirmed = membership("confirmed");
const withdrawn = membership("unsubscribed");
const subscriber = { id: 8, email: email.toUpperCase(), status: "enabled", lists: [pending] };
function results(...rows: (typeof subscriber)[]) {
  return { total: rows.length, results: rows };
}
function provider(...responses: unknown[]) {
  const calls: Request[] = [];
  const sync = listmonk(env, async (url, init) => {
    calls.push(new Request(url, init));
    const reply = responses.shift();
    if (reply instanceof Error) throw reply;
    return reply instanceof Response ? reply : Response.json({ data: reply });
  });
  return { calls, sync };
}

test("Listmonk signup and resend request only the default list and verify the resulting membership", async () => {
  for (const action of ["subscribe", "resend"] as const) {
    const first =
      action === "subscribe"
        ? results({ ...subscriber, email: "different@example.org", lists: [confirmed] })
        : results(subscriber);
    const { calls, sync } = provider(first, list, { has_optin: true }, results(subscriber));
    assert.deepEqual(await sync(email, action), { state: "pending", canRequest: true, confirmationRequested: true });
    assert.deepEqual(
      calls.map((r) => [r.method, new URL(r.url).pathname]),
      [
        ["GET", "/api/subscribers"],
        ["GET", "/api/lists/7"],
        ["POST", "/api/public/subscription"],
        ["GET", "/api/subscribers"],
      ],
    );
    const params = new URL(calls[0]!.url).searchParams;
    assert.equal(params.get("search"), "^test\\+tag@example\\.org$");
    assert.equal(params.has("query"), false);
    assert.ok(calls.every((r) => r.redirect === "manual"));
    assert.deepEqual(
      calls.map((r) => r.headers.has("authorization")),
      [true, true, false, true],
    );
    assert.deepEqual(await calls[2]!.json(), { email, list_uuids: [list.uuid] });
  }
});

test("Listmonk refuses ambiguous matches, other pending lists, suppression and stale actions", async () => {
  for (const status of ["disabled", "blocklisted"]) {
    const { calls, sync } = provider(results({ ...subscriber, status }));
    assert.deepEqual(await sync(email, "resend"), { state: "blocked", canRequest: false });
    assert.equal(calls.length, 1);
  }
  for (const lists of [
    [pending, membership("unconfirmed", 9)],
    [membership("unconfirmed", 9)],
    [confirmed],
    [withdrawn],
  ]) {
    const { calls, sync } = provider(results({ ...subscriber, lists }));
    const result = await sync(email, lists.includes(pending) || lists.includes(withdrawn) ? "resend" : "subscribe");
    assert.equal(result.confirmationRequested, undefined);
    assert.equal(calls.length, 1);
  }
  for (const rows of [results(subscriber, subscriber), { total: 2, results: [subscriber] }]) {
    await assert.rejects(provider(rows).sync(email, "resend"), { reason: "lookup_ambiguous" });
  }
});

test("Listmonk withdrawal leaves other lists alone and detects silent failures", async () => {
  for (const target of [confirmed, pending]) {
    const other = membership("unconfirmed", 23);
    const before = results({ ...subscriber, lists: [target, other] });
    const after = results({ ...subscriber, lists: [withdrawn, other] });
    const { calls, sync } = provider(before, true, after);
    assert.equal((await sync(email, "unsubscribe")).state, "unsubscribed");
    assert.equal(calls[1]!.method, "PUT");
    assert.equal(new URL(calls[1]!.url).pathname, "/api/subscribers/lists");
    assert.deepEqual(await calls[1]!.json(), { ids: [8], target_list_ids: [7], action: "unsubscribe" });
    await assert.rejects(provider(before, true, before).sync(email, "unsubscribe"), {
      reason: "unsubscribe_unverified",
    });
  }
});

test("Listmonk rejects invalid configuration, unsafe lists, failures and negative acknowledgements", async () => {
  assert.throws(() => listmonk({ ...env, LISTMONK_ENDPOINT: "http://provider.invalid" }), { kind: "configuration" });
  for (const change of [{ type: "private" }, { optin: "single" }, { status: "archived" }, { id: 9 }]) {
    const { calls, sync } = provider(results(), { ...list, ...change });
    await assert.rejects(sync(email, "subscribe"));
    assert.equal(calls.length, 2);
  }
  await assert.rejects(provider(new Error(email)).sync(email, "status"), {
    kind: "network",
    message: "lookup_network",
  });
  await assert.rejects(provider(new Response("not JSON")).sync(email, "status"), { reason: "lookup_response" });
  await assert.rejects(provider(results(), list, { has_optin: false }).sync(email, "subscribe"), {
    reason: "confirmation_not_requested",
  });
  await assert.rejects(provider(results(), list, { has_optin: true }, results()).sync(email, "subscribe"), {
    reason: "confirmation_unverified",
  });
});

test("Directus newsletter binds the account, limits resends and logs failed syncs without provider data", async (t) => {
  const events: Record<string, unknown>[] = [];
  const log = (row: Record<string, unknown>) => events.push(row);
  const headers = new Headers();
  const reply = {
    code: 200,
    body: {} as unknown,
    setHeader: (key: string, value: string) => headers.set(key, value),
    status(code: number) {
      this.code = code;
      return this;
    },
    json(value: unknown) {
      this.body = value;
    },
  };
  type Handler = (req: unknown, res: typeof reply) => Promise<unknown>;
  let post: Handler;
  let get: Handler;
  let accountEmail = email;
  const router = {
    get(_path: string, fn: Handler) {
      get = fn;
    },
    delete() {},
    post(_path: string, fn: Handler) {
      post = fn;
    },
  };
  const reservations: string[] = [];
  const user = "b74a7bea-79b9-455e-a5a2-910d9f11b22b";
  const requestId = "571ab0be-8d75-4932-a474-41384f449e01";
  const trx = Object.assign(
    (table: string) => {
      let subject: string;
      const q = {
        where(filter: { subject: string } | string) {
          if (typeof filter !== "string") subject = filter.subject;
          return q;
        },
        forUpdate: () => q,
        count: () => q,
        delete: () => 0,
        first: () =>
          table === "directus_users"
            ? { email: accountEmail.toUpperCase() }
            : { count: reservations.filter((s) => s === subject).length },
        insert: (row: { subject: string }) => reservations.push(row.subject),
      };
      return q;
    },
    { raw: () => ({ rows: [{ now: new Date() }] }) },
  );
  const context = {
    database: { transaction: (run: (tx: typeof trx) => unknown) => run(trx) },
    env,
    logger: { error: log, warn: log, info: log },
  };
  type Args = Parameters<typeof registerNewsletter>;
  registerNewsletter(router as unknown as Args[0], context as unknown as Args[1]);
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response("provider-canary", { status: 503 }));
  const send = (body: unknown) =>
    withLogContext({ requestId, user: () => user, userAgent: null }, () =>
      post({ accountability: { user }, body, is: () => true }, reply),
    );
  await send({ action: "subscribe", email: "another@example.org" });
  assert.equal(reply.code, 400);
  assert.equal(fetch.mock.callCount(), 0);
  await send({ action: "subscribe" });
  assert.equal(reply.code, 502);
  assert.equal(headers.get("cache-control"), "private, no-store");
  assert.equal(events[0]!.event, "directus.newsletter.sync_failed");
  assert.equal(events[0]!.severity, "error");
  assert.equal(events[0]!.requestId, requestId);
  assert.equal(events[0]!.status, 503);
  assert.equal(events[0]!.failureKind, "upstream");
  assert.equal(events[0]!.resource, "subscribe.lookup_http");
  assert.doesNotMatch(JSON.stringify([events, reply.body]), /@|private-token|provider-canary/);
  await send({ action: "resend" });
  assert.equal(reply.code, 429);
  assert.equal(headers.get("retry-after"), "60");
  assert.equal(events[1]!.event, "directus.newsletter.rejected");
  assert.equal(fetch.mock.callCount(), 1);

  // The account changes address after an explicit request. A status refresh
  // must look up the new address without carrying over the old membership.
  const calls: Request[] = [];
  accountEmail = "new@example.org";
  fetch.mock.mockImplementation(async (url: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(url, init);
    calls.push(request);
    return Response.json({ data: calls.length === 1 ? results({ ...subscriber, lists: [confirmed] }) : list });
  });
  reply.code = 200;
  await get!({ accountability: { user } }, reply);
  assert.equal(reply.code, 200);
  assert.deepEqual(reply.body, { state: "not_subscribed", canRequest: true });
  assert.deepEqual(
    calls.map((request) => request.method),
    ["GET", "GET"],
  );
  assert.equal(new URL(calls[0]!.url).searchParams.get("search"), "^new@example\\.org$");
});
