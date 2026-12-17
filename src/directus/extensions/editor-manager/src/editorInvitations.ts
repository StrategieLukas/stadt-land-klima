import { createError } from "@directus/errors";
import type { RegisterFunctions, HookExtensionContext } from "@directus/types";
import { extensionLog } from "../../shared/securityLogger.ts";
import { z } from "zod";
import { createLocalteamUser, emailAddress, sendLocalteamInvitation } from "./invitations.ts";

const InvalidInvitation = createError("INVALID_LOCALTEAM_INVITATION", "Enter an email and select a localteam.", 400);
const ForbiddenTeam = createError(
  "LOCALTEAM_ACCESS_DENIED",
  "You can only invite members to your own localteams.",
  403,
);
const InvitationFields = z.strictObject({
  invite_email: emailAddress,
  localteam_id: z.uuid(),
  organisation: z.string().trim().max(255).nullish(),
  internal_comment: z.string().trim().max(5000).nullish(),
});

export default ({ filter }: RegisterFunctions, { services, getSchema, logger }: HookExtensionContext) => {
  filter<Record<string, unknown>>("editors.items.create", async (payload, _meta, event) => {
    const actor = event.accountability;
    if (!actor?.user) throw new ForbiddenTeam();
    if ("user_id" in payload) throw new InvalidInvitation();
    const input = InvitationFields.safeParse(payload);
    if (!input.success) throw new InvalidInvitation();
    const { invite_email: email, localteam_id: localteamId } = input.data;

    if (!actor.admin) {
      const membership = await event
        .database("junction_directus_users_localteams as membership")
        .join("directus_users as users", "membership.directus_users_id", "users.id")
        .join("directus_roles as roles", "users.role", "roles.id")
        .where({ "membership.localteam_id": localteamId, "users.id": actor.user, "users.status": "active" })
        .whereIn("roles.name", ["LokalteamMitglied", "LokalteamAdmin"])
        .first("membership.id");
      if (!membership || input.data.internal_comment != null) throw new ForbiddenTeam();
    }

    const options = {
      schema: event.schema ?? (await getSchema()),
      knex: event.database,
      accountability: { ...actor, admin: true },
    };
    const localteam = await new services.ItemsService("localteams", options).readOne(localteamId, {
      fields: ["municipality_name"],
    });
    const sender = await new services.UsersService(options).readOne(actor.user, {
      fields: ["first_name", "last_name"],
    });
    const user = await createLocalteamUser(services, options, { email }, "LokalteamMitglied", localteamId);
    await sendLocalteamInvitation(services, options, {
      email,
      url: user.inviteUrl(),
      municipalityName: String(localteam.municipality_name),
      inviterName: [sender.first_name, sender.last_name].filter(Boolean).join(" ") || "Stadt.Land.Klima!",
    });
    const { invite_email: _email, ...editor } = input.data;
    return { ...editor, user_id: user.id };
  });

  // User references are assigned during creation and should stay stable.
  filter<Record<string, unknown>>("editors.items.update", (payload) => {
    if ("user_id" in payload || "invite_email" in payload || "localteam_id" in payload) throw new InvalidInvitation();
    return payload;
  });

  filter<string[]>("editors.items.delete", async (keys, _meta, event) => {
    const actor = event.accountability;
    if (!actor?.admin) return keys;
    // An editor assignment grants access to one team. Account offboarding is separate.
    const assignments: { id: string; user_id: string; localteam_id: string }[] = await event
      .database("editors")
      .join("localteams", "editors.localteam_id", "localteams.id")
      .whereIn("editors.id", keys)
      .whereNotNull("editors.user_id")
      .whereRaw("editors.user_id IS DISTINCT FROM localteams.admin_id")
      .select("editors.id", "editors.user_id", "editors.localteam_id");
    const options = { schema: event.schema ?? (await getSchema()), knex: event.database, accountability: actor };
    const memberships = new services.ItemsService("junction_directus_users_localteams", options);
    for (const { id, user_id, localteam_id } of assignments) {
      const links: { id: string }[] = await event
        .database("junction_directus_users_localteams")
        .where({ directus_users_id: user_id, localteam_id })
        .select("id")
        .forUpdate();
      if (!links.length) continue;
      await memberships.deleteMany(links.map((link) => link.id));
      extensionLog(logger, "info", "directus.editor.membership_removed", {
        userId: actor.user,
        resource: "editors",
        resourceId: id,
        outcome: "success",
      });
    }
    return keys;
  });
};
