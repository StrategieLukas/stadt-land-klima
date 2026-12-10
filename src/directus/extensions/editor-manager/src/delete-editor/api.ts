import { extensionLog } from "../../../shared/securityLogger.ts";
import { ForbiddenError, InvalidPayloadError } from "@directus/errors";
import type { ApiExtensionContext } from "@directus/types";
import type { OperationContext } from "../types";

export default {
  id: "delete-editor",
  handler: async (
    { keys }: { keys: string | string[] },
    context: OperationContext & { database: ApiExtensionContext["database"] },
  ) => {
    const actor = context.accountability;
    if (!actor?.user) throw new ForbiddenError();
    const ids = [...new Set(Array.isArray(keys) ? keys : [keys])];
    if (!ids.length || ids.some((id) => typeof id !== "string" || !id)) {
      throw new InvalidPayloadError({ reason: "Missing editor record keys" });
    }

    // Resolve only the requested records under the original caller's permission.
    const editors = await new context.services.ItemsService("editors", {
      schema: await context.getSchema(),
      accountability: actor,
    }).readMany(ids);
    if (editors.length !== ids.length) throw new ForbiddenError();

    await context.database.transaction(async (trx) => {
      const current = await trx("editors").whereIn("id", ids).forUpdate().select("id", "email", "localteam_id");
      if (current.length !== ids.length) throw new ForbiddenError();
      for (const { id, email, localteam_id: team } of current) {
        const owner = await trx("localteams").where({ id: team }).first("admin_id");
        if (!owner || (!actor.admin && owner.admin_id !== actor.user)) throw new ForbiddenError();
        const user = await trx("directus_users").whereRaw("lower(email) = lower(?)", [email]).first("id");
        if (!user || owner.admin_id === user.id) continue;
        await trx("junction_directus_users_localteams")
          .where({ directus_users_id: user.id, localteam_id: team })
          .delete();
        extensionLog(context.logger, "info", "directus.editor.membership_removed", {
          userId: actor.user,
          resource: "editors",
          resourceId: id,
          outcome: "success",
        });
      }
    });
    return ids;
  },
};
