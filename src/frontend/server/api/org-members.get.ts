import { z } from "zod";
import { readUsers } from "@directus/sdk";
import { TeamMemberSchema } from "~/shared/contracts/content";
import { parseCms } from "~/server/utils/parseCms";
import { createDirectusServerClient } from "../utils/directusServerClient";

export default defineEventHandler(async () => {
  const users = await createDirectusServerClient().request(
    readUsers({
      fields: ["id", "first_name", "last_name", "avatar", "bio", "public_email"],
      filter: { show_on_team_page: { _eq: true } },
      limit: -1,
    }),
  );
  // Parse into the public contract so no other user field (for example the login email) can pass through.
  return parseCms(z.array(TeamMemberSchema), users);
});
