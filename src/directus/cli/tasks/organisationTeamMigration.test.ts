import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import readYamlFile from "./shared/readYamlFile.ts";
import { legacyMembershipKeys, organisationTeamSeeds } from "../shared/organisationTeamMigration.ts";
import { LEGACY_TEAM_KEY_ALIASES, ORGANISATION_TEAM_KEY } from "../../../frontend/shared/organisationTeamKeys.ts";

test("legacy assignments map once, malformed memberships cannot be silently cleared", () => {
  assert.deepEqual(legacyMembershipKeys(["vorstand", "kassenwart", "technik", "backoffice"]), [
    "board",
    "software_development",
    "backoffice",
  ]);
  for (const invalid of ["technik", ["technik", 3], null, {}, [""], ["a".repeat(51)]])
    assert.throws(() => legacyMembershipKeys(invalid), /Invalid/);
});

test("Studio and the importer agree on reserved aliases, valid keys and seed targets", () => {
  const aliases = Object.keys(LEGACY_TEAM_KEY_ALIASES);
  assert.ok(aliases.indexOf("vorstand") < aliases.indexOf("kassenwart"));
  const field = readYamlFile(
    fileURLToPath(new URL("../../schema/fields/organisation_teams/team_key.yaml", import.meta.url)),
    z.object({
      meta: z.object({
        readonly: z.literal(false),
        validation: z.object({
          _and: z.tuple([
            z.object({ team_key: z.object({ _regex: z.string() }) }),
            z.object({ team_key: z.object({ _nin: z.array(z.string()) }) }),
          ]),
        }),
      }),
    }),
  );
  const [pattern, reserved] = field.meta.validation._and;
  assert.equal(pattern.team_key._regex, ORGANISATION_TEAM_KEY.source);
  assert.deepEqual(reserved.team_key._nin, aliases);
  const seeded = organisationTeamSeeds();
  assert.equal(seeded.get("planning_team")?.accepts_jobs, false);
  assert.equal(seeded.get("board")?.accepts_jobs, false);
  assert.equal(seeded.get("software_development")?.accepts_jobs, true);
});
