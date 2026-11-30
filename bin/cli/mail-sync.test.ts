import { test } from "node:test";
import assert from "node:assert/strict";
import { syncGroupMail } from "./mail-sync.ts";

test("Authentik group mail reconciles managed Stalwart lists, previews changes and rejects conflicts", async (t) => {
  const group = "6a4135c0-a7f2-428a-bca3-408e26ca3709";
  const attributes = {
    mail: "community@example.org",
    mailAlias: ["onboarding@example.org"],
    mailRecipients: ["volunteer@example.net"],
  };
  const env = {
    NUXT_AUTHENTIK_MAIL_GROUPS: JSON.stringify({ lokalteams: group }),
    NUXT_AUTHENTIK_URL: "https://identity.example.org",
    NUXT_AUTHENTIK_TOKEN: "authentik-token",
    SLK_STALWART_URL: "https://mail.example.org",
    SLK_STALWART_TOKEN: "stalwart-token",
  };
  let lists: Record<string, unknown>[] = [];
  const writes: Record<string, unknown>[] = [];
  let rejectWrites = false;
  t.mock.method(globalThis, "fetch", async (input: URL, request: RequestInit) => {
    const headers = new Headers(request.headers);
    assert.equal(request.redirect, "error");
    if (input.origin === env.NUXT_AUTHENTIK_URL) {
      assert.equal(input.pathname, `/api/v3/core/groups/${group}/`);
      assert.equal(headers.get("authorization"), "Bearer authentik-token");
      return Response.json({ pk: group, name: "Local teams", attributes });
    }
    assert.equal(input.href, "https://mail.example.org/jmap/");
    assert.equal(headers.get("authorization"), "Bearer stalwart-token");
    const {
      methodCalls: [[method, args, callId]],
    } = JSON.parse(String(request.body));
    let result;
    if (method === "x:Domain/get") {
      result = { list: [{ id: "d1", name: "example.org" }], notFound: [] };
    } else if (method === "x:MailingList/get") {
      result = { list: lists, notFound: [] };
    } else {
      assert.equal(method, "x:MailingList/set");
      assert.equal(args.destroy, undefined);
      writes.push(args);
      if (rejectWrites) {
        result = { notUpdated: { a1: { type: "forbidden" } } };
      } else if (args.create.list0) {
        lists = [{ ...args.create.list0, id: "a1" }];
        result = { created: { list0: { id: "a1" } } };
      } else {
        lists = [{ ...args.update.a1, id: "a1" }];
        result = { updated: { a1: null } };
      }
    }
    return Response.json({ methodResponses: [[method, result, callId]] });
  });
  assert.deepEqual(await syncGroupMail("plan", env), [{ group: "lokalteams", change: "create" }]);
  assert.equal(writes.length, 0);
  assert.deepEqual(await syncGroupMail("apply", env), [{ group: "lokalteams", change: "create" }]);
  assert.deepEqual(lists[0]?.aliases, { "0": { name: "onboarding", domainId: "d1", enable: true } });
  assert.deepEqual(lists[0]?.recipients, { "volunteer@example.net": true });
  assert.deepEqual(await syncGroupMail("apply", env), [{ group: "lokalteams", change: "unchanged" }]);
  assert.equal(writes.length, 1);

  attributes.mailAlias = [];
  rejectWrites = true;
  await assert.rejects(syncGroupMail("apply", env), /Stalwart rejected one or more list changes/);
  rejectWrites = false;
  assert.deepEqual(await syncGroupMail("apply", env), [{ group: "lokalteams", change: "update" }]);
  assert.deepEqual(lists[0]?.aliases, {});

  lists = [{ id: "other-list", name: "community", domainId: "d1" }];
  await assert.rejects(syncGroupMail("apply", env), /Stalwart address conflict/);
  attributes.mailRecipients = [attributes.mail];
  await assert.rejects(syncGroupMail("apply", env), /Forwarding loop/);
  assert.equal(writes.length, 3);
});
