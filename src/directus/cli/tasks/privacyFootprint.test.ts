import { test } from "node:test";
import assert from "node:assert/strict";
import { collectPrivacyFootprint, parseSubject } from "./privacyFootprint.ts";

test("privacy footprint requires an explicit scoped request and excludes credential fields", async () => {
  for (const value of [
    {},
    { caseReference: "case-1234" },
    { caseReference: "case-1234", email: "malformed" },
    { caseReference: "case-1234", email: "person@example.org", collection: "directus_users" },
  ])
    assert.throws(() => parseSubject(value), /private request file/);
  const subject = parseSubject({ caseReference: "case-1234", email: "Person@example.org" });
  const calls: { path: string; fields: string; filter: Record<string, unknown> }[] = [];
  const report = await collectPrivacyFootprint(subject, async (path, fields, filter) => {
    calls.push({ path, fields, filter });
    return path === "/users" ? [{ id: "fixture-user", email: "Person@example.org" }] : [];
  });
  assert.equal(report.caseReference, "case-1234");
  assert.deepEqual(calls.find(({ path }) => path === "/users")?.filter, {
    email: { _icontains: "person@example.org" },
  });
  assert.deepEqual(calls.find(({ path }) => path === "/items/editors")?.filter, {
    user_id: { _in: ["fixture-user"] },
  });
  assert(calls.some(({ path }) => path === "/items/feedback"));
  assert(calls.some(({ path }) => path === "/items/user_consent"));
  assert(calls.some(({ path }) => path === "/activity"));
  for (const { fields, filter } of calls) {
    assert(Object.keys(filter).length);
    assert.doesNotMatch(fields, /\*|token|password|tfa_secret/);
  }
  assert.deepEqual(calls.find(({ path }) => path === "/items/feedback")?.filter, {
    sender_contact: { _icontains: "person@example.org" },
  });
});

test("a mismatched account and address fail before any private collection is read", async () => {
  const userId = "11111111-2222-4333-8444-555555555555";
  const subject = parseSubject({ caseReference: "test-1234", userId, email: "other@example.org" });
  await assert.rejects(
    collectPrivacyFootprint(subject, async (path) => {
      assert.equal(path, "/users");
      return [{ id: userId, email: "account@example.org" }];
    }),
    /does not match/,
  );
});

test("case-insensitive lookup excludes partial matches and drops helper fields", async () => {
  const subject = parseSubject({ caseReference: "case-1234", email: "Person@example.org" });
  const report = await collectPrivacyFootprint(subject, async (path, fields) => {
    if (path === "/users") return [{ id: "unrelated", email: "anotherperson@example.org" }];
    if (path === "/items/feedback") {
      assert.ok(fields.includes("sender_contact"));
      return [
        { id: 1, sender_contact: "PERSON@Example.org" },
        { id: 2, sender_contact: "anotherperson@example.org" },
      ];
    }
    return [];
  });
  assert.deepEqual(report.accounts, []);
  assert.deepEqual(report.records.feedback, [{ id: 1 }]);
  await assert.rejects(
    collectPrivacyFootprint(subject, async () => [
      { id: "a", email: subject.email },
      { id: "b", email: subject.email },
    ]),
    /could not be verified/,
  );
});
