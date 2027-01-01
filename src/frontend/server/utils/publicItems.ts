import type { H3Event } from "h3";
import { cmsRows } from "~/server/utils/cmsValue";
import { publicReadCommand, type PublicItemsQuery } from "./publicReadCommand";
import { createError } from "h3";
import { createDirectusServerClient } from "./directusServerClient";

/** Read all matching public rows or fail explicitly; never silently truncate charts. */
export async function readPublicItems(collection: string, query: PublicItemsQuery, maximum = 100000, event?: H3Event) {
  const client = createDirectusServerClient(event);
  const rows: Record<string, unknown>[] = [];
  for (let offset = 0; offset <= maximum; offset += 1000) {
    const page = await client
      .request(
        publicReadCommand(collection, {
          ...query,
          sort: query.sort ?? ["id"],
          limit: Math.min(1000, maximum + 1 - offset),
          offset,
        }),
      )
      .then(cmsRows);
    rows.push(...page);
    if (rows.length > maximum) throw createError({ statusCode: 502, statusMessage: "Public data limit exceeded" });
    if (page.length < 1000) return rows;
  }
  return rows;
}
