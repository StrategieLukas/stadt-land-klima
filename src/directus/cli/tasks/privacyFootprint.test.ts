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
    return path === "/users" ? [{ id: "fixture-user" }] : [];
  });
  assert.equal(report.caseReference, "case-1234");
  assert.deepEqual(calls.find(({ path }) => path === "/users")?.filter, { email: { _eq: "person@example.org" } });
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
    sender_contact: { _in: ["Person@example.org", "person@example.org"] },
  });
});
