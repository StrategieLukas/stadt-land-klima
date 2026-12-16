import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  LEGACY_TEAM_KEY_ALIASES,
  ORGANISATION_TEAM_CATEGORIES,
  ORGANISATION_TEAM_KEY,
  ORGANISATION_TEAM_STATUSES,
  resolveTeamKey,
} from "../../../frontend/shared/organisationTeamKeys.ts";
import readYamlFile from "../tasks/shared/readYamlFile.ts";

const TeamSeedSchema = z.object({
  team_key: z.string().regex(ORGANISATION_TEAM_KEY),
  label: z.string().trim().min(1).max(255),
  sort: z.number().int(),
  category: z.enum(ORGANISATION_TEAM_CATEGORIES),
  status: z.enum(ORGANISATION_TEAM_STATUSES),
  accepts_jobs: z.boolean().default(true),
});

export function organisationTeamSeeds() {
  const seeds = readYamlFile(
    fileURLToPath(new URL("../../contents/organisation_teams.yaml", import.meta.url)),
    TeamSeedSchema.array(),
  );
  const byKey = new Map(seeds.map((team) => [team.team_key, team]));
  if (byKey.size !== seeds.length || seeds.some((team) => resolveTeamKey(team.team_key) !== team.team_key))
    throw new Error("Duplicate or reserved organisation team key in seeds");
  for (const key of Object.values(LEGACY_TEAM_KEY_ALIASES))
    if (!byKey.has(key)) throw new Error(`Missing organisation team seed for ${key}`);
  return byKey;
}

export function legacyMembershipKeys(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((entry) => typeof entry === "string" && ORGANISATION_TEAM_KEY.test(entry)))
    throw new Error("Invalid directus_users.slk_team value. Correct the legacy assignments before retrying.");
  return [...new Set(value.map(resolveTeamKey))];
}
