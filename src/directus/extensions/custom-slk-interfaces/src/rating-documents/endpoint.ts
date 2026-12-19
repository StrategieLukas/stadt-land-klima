import { randomUUID } from "node:crypto";
import type { Accountability, ApiExtensionContext } from "@directus/types";
import type { Request, Response, Router } from "express";
import { z } from "zod";
import { authorizedLocalteams } from "../../../shared/localteamAccess.ts";
import { consumeAccountQuota } from "../../../shared/accountQuota.ts";
import { RATE_LIMIT_CONFIG } from "../../../../../frontend/server/utils/rateLimitConfig.ts";
import { MAX_DOCUMENT_BYTES, MAX_DOCUMENTS } from "./document.ts";
import { isPdf, readCitation } from "./validation.ts";

type Database = ApiExtensionContext["database"];
type PersonalRequest = Request & { accountability?: Accountability };
const table = "rating_documents";
const quota = "rating_document_requests";
const fields = ["id", "title", "document_date", "locator", "created_at"];
const keys = ["rating-document-write", "rating-document-read"];
const lifetime = Math.max(...keys.map((k) => RATE_LIMIT_CONFIG[k]!.windowSeconds));

async function allowed(database: Database, user: string, write: boolean) {
  return database.transaction(async (trx) => {
    await trx.raw("SELECT pg_advisory_xact_lock(hashtext(?), hashtext(?))", [quota, user]);
    await trx(quota)
      .where("created_at", "<", trx.raw("clock_timestamp() - ? * interval '1 second'", [lifetime]))
      .delete();
    return consumeAccountQuota(trx, user, [write ? "rating-document-write" : "rating-document-read"], quota);
  });
}

// Never use the general asset library. Access follows current team membership
// and is bound to the original team as well as the rating on every operation.
async function teamFor(db: Database, rating: string, actor: Accountability, access: "read" | "write" | "writeLocked") {
  const query = db("ratings_measures as r")
    .join("measures as m", "m.id", "r.measure_id")
    .join("measure_catalog as c", "c.id", "m.catalog_version")
    .where({
      "r.id": rating,
      "r.measure_published": true,
      "m.status": "published",
      "c.hidden": false,
      "c.isCurrentBackend": true,
    })
    .select("r.localteam_id as team");
  if (!actor.admin) {
    query.whereIn(
      "r.localteam_id",
      authorizedLocalteams(db, actor, access === "read" ? "readDocuments" : "writeDocuments"),
    );
  }
  if (access === "writeLocked") query.forUpdate("r");
  const row = await query.first();
  return row?.team as string | undefined;
}

async function receive(req: Request) {
  const size = Number(req.get("Content-Length"));
  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_DOCUMENT_BYTES) return null;
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > size) return null;
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  return size === length && isPdf(bytes) ? bytes : null;
}

export default {
  id: "rating-documents",
  handler(router: Router, { database, services, getSchema }: ApiExtensionContext) {
    async function handle(req: PersonalRequest, res: Response) {
      res.set({
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      });
      const actor = req.accountability;
      const { rating, id } = req.params;
      const write = req.method === "POST" || req.method === "DELETE";
      const site = req.get("Sec-Fetch-Site");
      if (!actor?.user || actor.share || (site && site !== "same-origin") || req.get("X-SLK-Documents") !== "1")
        return res.sendStatus(403);
      if (!z.uuid().safeParse(rating).success || (id !== undefined && !z.uuid().safeParse(id).success))
        return res.sendStatus(400);
      try {
        if (!(await allowed(database, actor.user, write))) return res.sendStatus(429);
        const team = await teamFor(database, rating, actor, write ? "write" : "read");
        if (!team) return res.sendStatus(403);
        if (!actor.admin) {
          // Keep the private store subject to Directus item filters as well as
          // the explicit team and document grants, including future restrictions.
          const options = { schema: await getSchema(), knex: database, accountability: actor };
          const ratings = new services.ItemsService("ratings_measures", options);
          const visible = await ratings.readByQuery({ fields: ["id"], filter: { id: { _eq: rating } }, limit: 1 });
          if (!visible.length) return res.sendStatus(403);
          if (write) {
            const permissions = await new services.PermissionsService(options).getItemPermissions(
              "ratings_measures",
              rating,
            );
            if (!permissions.update?.access) return res.sendStatus(403);
          }
        }
        if (!write) {
          const rows = database(table).where({ rating, team });
          if (!id)
            return res.json({ data: await rows.select(fields).orderBy("created_at", "asc").limit(MAX_DOCUMENTS) });
          const item = await rows.where({ id }).select("payload").first();
          if (!item) return res.sendStatus(404);
          res.set({
            "Content-Type": "application/octet-stream",
            "Content-Disposition": 'attachment; filename="source.pdf"',
          });
          return res.send(Buffer.from(item.payload, "base64"));
        }
        if (req.method === "DELETE") {
          const removed = await database.transaction(async (trx) => {
            if ((await teamFor(trx, rating, actor, "writeLocked")) !== team) return 0;
            return trx(table).where({ id, rating, team }).delete();
          });
          return res.sendStatus(removed ? 204 : 404);
        }
        if (!req.is("application/pdf") || req.get("Content-Encoding")) return res.sendStatus(415);
        if (Number(req.get("Content-Length")) > MAX_DOCUMENT_BYTES) return res.sendStatus(413);
        const citation = readCitation(req.get("X-SLK-Citation"));
        if (!citation) return res.sendStatus(400);
        const file = await receive(req);
        if (!file) return res.sendStatus(400);
        const row = await database.transaction(async (trx) => {
          if ((await teamFor(trx, rating, actor, "writeLocked")) !== team) return null;
          const count = await trx(table).where({ rating }).count({ n: "id" }).first();
          if (Number(count?.n) >= MAX_DOCUMENTS) return null;
          const [item] = await trx(table)
            .insert({
              id: randomUUID(),
              rating,
              team,
              ...citation,
              created_at: trx.fn.now(),
              payload: file.toString("base64"),
            })
            .returning(fields);
          return item;
        });
        return row ? res.status(201).json({ data: row }) : res.sendStatus(409);
      } catch {
        // Database errors can contain the complete payload or private metadata.
        return res.sendStatus(503);
      }
    }
    router.get("/:rating", handle);
    router.get("/:rating/:id", handle);
    router.post("/:rating", handle);
    router.delete("/:rating/:id", handle);
  },
};
