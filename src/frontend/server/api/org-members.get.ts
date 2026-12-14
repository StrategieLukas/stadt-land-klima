import { z } from "zod";
import { readUsers } from "@directus/sdk";
import { TeamMemberSchema } from "~/shared/contracts/content";
import { parseCms } from "~/server/utils/parseCms";
import { createDirectusServerClient } from "../utils/directusServerClient";

const CmsMemberSchema = TeamMemberSchema.omit({ teams: true }).extend({
  teams: z
    .array(z.object({ organisation_teams_id: z.object({ team_key: z.string() }).nullish() }).nullish())
    .nullish()
    .transform((rows) => [...new Set((rows ?? []).flatMap((row) => row?.organisation_teams_id?.team_key ?? []))]),
});

export default defineEventHandler(async () => {
  const users = await createDirectusServerClient().request(
    readUsers({
      fields: [
        "id",
        "first_name",
        "last_name",
        "avatar",
        "bio",
        "public_email",
        "teams.organisation_teams_id.team_key",
      ],
      filter: { show_on_team_page: { _eq: true } },
      limit: -1,
    }),
  );
  // Parse into the public contract so no other user field (for example the login email) can pass through.
  return parseCms(z.array(CmsMemberSchema), users).map((member) => TeamMemberSchema.parse(member));
});
