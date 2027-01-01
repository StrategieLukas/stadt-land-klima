import type { Accountability, ApiExtensionContext } from "@directus/types";
import type { Request, Response, Router } from "express";
import { z } from "zod";
import { authorizedLocalteams } from "../../../shared/localteamAccess.ts";
import { consumeAccountQuota } from "../../../shared/accountQuota.ts";
import { RATE_LIMIT_CONFIG } from "../../../../../frontend/server/utils/rateLimitConfig.ts";

function deny(res: Response, status: number, code: string) {
  return res.status(status).json({ errors: [{ extensions: { code } }] });
}

const limit = "localteam-roster";
const table = "role_invitation_requests";

async function allowRead(database: ApiExtensionContext["database"], user: string) {
  return database.transaction(async (trx) => {
    await trx.raw("SELECT pg_advisory_xact_lock(hashtext(?), hashtext(?))", [limit, user]);
    await trx(table)
      .where({ subject: limit + ":" + user })
      .where(
        "created_at",
        "<",
        trx.raw("clock_timestamp() - ? * interval '1 second'", [RATE_LIMIT_CONFIG[limit]!.windowSeconds]),
      )
      .delete();
    return consumeAccountQuota(trx, user, [limit], table);
  });
}

export default {
  id: "localteam-roster-api",
  handler(router: Router, { database }: ApiExtensionContext) {
    router.get("/:id", async (req: Request & { accountability?: Accountability }, res: Response) => {
      res.setHeader("Cache-Control", "private, no-store");
      const actor = req.accountability;
      if (!actor?.user || actor.share || !actor.app) return deny(res, 403, "FORBIDDEN");
      const id = z.uuid().safeParse(req.params.id);
      if (!id.success || Object.keys(req.query).length) return deny(res, 400, "INVALID_PAYLOAD");
      try {
        if (!(await allowRead(database, actor.user))) return deny(res, 429, "REQUESTS_EXCEEDED");
        // Keep contacts scoped to this team in the same statement that checks
        // the viewer. An editor record or admin designation alone is not membership.
        const members = database("junction_directus_users_localteams as link")
          .join("localteams as team", "team.id", "link.localteam_id")
          .join("directus_users as person", "person.id", "link.directus_users_id")
          .where("team.id", id.data)
          .select(
            "person.id",
            "person.first_name",
            "person.last_name",
            "person.email",
            "person.verified",
            "person.status",
            database.raw("team.admin_id IS NOT DISTINCT FROM person.id as leader"),
          )
          .orderBy("leader", "desc")
          .orderBy("person.last_name")
          .orderBy("person.first_name")
          .orderBy("person.id");
        if (!actor.admin) {
          members.where("person.status", "active").whereIn("team.id", authorizedLocalteams(database, actor, "roster"));
        }
        const rows = await members;
        if (!actor.admin && !rows.length) return deny(res, 403, "FORBIDDEN");
        return res.json({ data: rows });
      } catch {
        return deny(res, 500, "INTERNAL_SERVER_ERROR");
      }
    });
  },
};
