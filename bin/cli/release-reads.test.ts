import { test } from "node:test";
import assert from "node:assert/strict";
import { checkReleaseRead, verifyPublicReads } from "./release-reads.ts";
import { CommandError } from "./process.ts";
import { checkRollbackCompatibility, removedReads, gatewayStatus } from "./release-compatibility.ts";
import { root } from "./process.ts";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

test("release GETs retry only unavailable or empty results and cover the organisation at both origins", async () => {
  const calls: string[] = [];
  const delays: number[] = [];
  await verifyPublicReads(
    "https://website.test",
    "9000",
    async (_, args) => {
      const url = args.at(-1)!;
      calls.push(url);
      if (calls.length === 1) throw new CommandError(28, "curl");
      if (calls.length === 2) return '{"pages":[]}\n200';
      return url.endsWith("site-layout") ? '{"pages":[{}]}\n200' : "[{}]\n200";
    },
    async (ms) => {
      delays.push(ms);
    },
  );
  assert.deepEqual(delays, [1000, 2000]);
  let attempts = 0;
  await assert.rejects(
    verifyPublicReads(
      null,
      "9000",
      async () => (++attempts === 1 ? "private\n503" : "private\n403"),
      async () => {},
    ),
    /attempt 2.*HTTP 403/,
  );
  assert.equal(attempts, 2);
  for (const path of ["org-members", "public/organisation-teams"])
    assert.equal(calls.filter((url) => url.endsWith(path)).length, 2);
  assert.throws(() => checkReleaseRead("/api/public/site-layout", "{}"), /missing pages/);
  assert.throws(() => checkReleaseRead("/api/public/site-layout", '{"pages":false}'), /Malformed/);
  await assert.rejects(
    verifyPublicReads(
      "https://website.test",
      "9000",
      async () => '{"pages":[]}\n200',
      async () => {},
    ),
    /local .*site-layout .*attempt 3.*empty/,
  );
  await assert.rejects(
    verifyPublicReads("https://website.test", "9000", async () => "<private>\n200"),
    /attempt 1.*non-JSON/,
  );
});

test("policy retirement is explicit and gateway drift can be checked without reading secrets", () => {
  const policy = (fields: string) =>
    `permissions: [{collection: organisation_teams, action: read, fields: [${fields}]}]`;
  const previous = policy("color,email"),
    next = policy("email");
  assert.deepEqual(removedReads(previous, next, []), ["organisation_teams.color"]);
  assert.deepEqual(removedReads(previous, next, ["organisation_teams.color"]), []);
  assert.deepEqual(removedReads(previous, next, ["organisation_teams.*"]), ["organisation_teams.color"]);
  assert.deepEqual(removedReads(policy("'*'"), next, ["organisation_teams.*"]), []);
  assert.throws(() => removedReads(previous, next, ["*.*"]));
  assert.equal(gatewayStatus(root, "0".repeat(64)), "drift");
  assert.equal(
    gatewayStatus(
      root,
      createHash("sha256")
        .update(readFileSync(join(root, "caddy/application.caddy")))
        .digest("hex"),
    ),
    "current",
  );
});

test("a policy removal requires prior retirement in the running revision", async () => {
  const policy = "src/directus/policies/Frontend-Server.yaml";
  const retirements = "podman/release/retired-reads.json";
  const files = new Map([
    ["active:" + policy, "permissions: [{collection: teams, action: read, fields: [contact, label]}]"],
    ["candidate:" + policy, "permissions: [{collection: teams, action: read, fields: [label]}]"],
    ["candidate:" + retirements, '["teams.contact"]'],
  ]);
  const check = () =>
    checkRollbackCompatibility(
      async (_, args) => {
        if (args[0] === "diff") return policy;
        if (args[0] === "ls-tree") return files.has(args[2] + ":" + retirements) ? retirements : "";
        assert.equal(args[0], "show");
        return files.get(args[1]!)!;
      },
      "active",
      "candidate",
    );
  await assert.rejects(check(), /teams.contact/);
  files.set("active:" + retirements, '["teams.contact"]');
  await check();
});
