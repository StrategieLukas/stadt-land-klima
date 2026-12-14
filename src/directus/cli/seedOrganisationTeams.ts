import { createItem, readItems } from "@directus/sdk";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import clearDirectusCache from "./tasks/shared/clearDirectusCache.ts";
import createDirectusClient from "./tasks/shared/createDirectusClient.ts";
import readYamlFile from "./tasks/shared/readYamlFile.ts";
import { ORGANISATION_TEAM_CATEGORIES } from "./shared/organisationTeamMigration.ts";

const TeamSeedSchema = z.object({
  team_key: z
    .string()
    .regex(/^[a-z][a-z0-9_-]*$/)
    .max(50),
  label: z.string().trim().min(1).max(255),
  sort: z.number().int(),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  category: z.enum(ORGANISATION_TEAM_CATEGORIES),
  status: z.enum(["active", "completed"]),
  accepts_jobs: z.boolean().default(true),
});

type TeamSeed = z.infer<typeof TeamSeedSchema>;

const seedFile = fileURLToPath(new URL("../contents/organisation_teams.yaml", import.meta.url));
const teams = readYamlFile(seedFile, TeamSeedSchema.array());
const client = createDirectusClient<{ organisation_teams: (TeamSeed & { id: string })[] }>();
let created = false;
for (const team of teams) {
  const findTeam = () =>
    client.request(
      readItems("organisation_teams", { filter: { team_key: { _eq: team.team_key } }, fields: ["id"], limit: 1 }),
    );
  if ((await findTeam()).length) continue;

  try {
    await client.request(createItem("organisation_teams", team));
    created = true;
  } catch (error) {
    // A concurrent import may have inserted the same unique key.
    if (!(await findTeam()).length) throw error;
  }
}
if (created) await clearDirectusCache();
