import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import readYamlFile from "./shared/readYamlFile.ts";
import {
  LEGACY_ORGANISATION_TEAMS,
  legacyMembershipKeys,
  migratedTeamKey,
} from "../shared/organisationTeamMigration.ts";

test("legacy organisation Team keys map to the current Teams", () => {
  assert.equal(migratedTeamKey("technik"), "software_development");
  assert.equal(migratedTeamKey("kassenwart"), "board");
  assert.equal(migratedTeamKey("backoffice"), "backoffice");
  assert.deepEqual(legacyMembershipKeys(["vorstand", "kassenwart", "technik", 3, null]), [
    "board",
    "software_development",
  ]);
  assert.deepEqual(legacyMembershipKeys("technik"), []);
});

test("the board is renamed before the treasurer is merged into it", () => {
  const order = LEGACY_ORGANISATION_TEAMS.map(({ legacy }) => legacy);
  assert.ok(order.indexOf("vorstand") < order.indexOf("kassenwart"));
  assert.equal(new Set(order).size, order.length);
});

test("renamed and seeded Teams agree on whether they accept jobs", () => {
  const seed = readYamlFile(
    fileURLToPath(new URL("../../contents/organisation_teams.yaml", import.meta.url)),
    z.array(z.object({ team_key: z.string(), accepts_jobs: z.boolean().default(true) }).loose()),
  );
  const seeded = new Map(seed.map((team) => [team.team_key, team.accepts_jobs]));
  for (const { legacy, key, acceptsJobs } of LEGACY_ORGANISATION_TEAMS) {
    assert.equal(seeded.get(key), acceptsJobs, `${legacy} -> ${key}`);
  }
  assert.equal(seeded.get("planning_team"), false);
  assert.equal(seeded.get("board"), false);
  assert.equal(seeded.get("software_development"), true);
});
