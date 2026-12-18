import { randomUUID } from "node:crypto";
import type { ApiExtensionContext } from "@directus/types";
import { RATE_LIMIT_CONFIG } from "../../../../../../frontend/server/utils/rateLimitConfig.ts";

const windows = ["consent-accept", "newsletter-status", "newsletter-manage", "newsletter-confirmation"];
export const maxWindow = Math.max(...windows.map((key) => RATE_LIMIT_CONFIG[key]!.windowSeconds));

// The caller serializes this account before debiting its independent sliding windows.
export async function consumeAccountQuota(trx: ApiExtensionContext["database"], user: string, limits: string[]) {
  const clock = (await trx.raw("SELECT clock_timestamp() AS now")) as { rows: { now: Date }[] };
  const now = clock.rows[0]!.now;
  const table = "newsletter_requests";
  for (const limit of limits) {
    const preset = RATE_LIMIT_CONFIG[limit]!;
    const subject = limit + ":" + user;
    const row = await trx(table)
      .where({ subject })
      .where("created_at", ">=", new Date(now.getTime() - preset.windowSeconds * 1000))
      .count({ count: "id" })
      .first();
    if (Number(row?.count ?? 0) >= preset.max) return false;
    await trx(table).insert({ id: randomUUID(), subject, created_at: now });
  }
  return true;
}

export async function pruneAccountQuotas(trx: ApiExtensionContext["database"]) {
  await trx("newsletter_requests")
    .where("created_at", "<", trx.raw("clock_timestamp() - ? * interval '1 second'", [maxWindow]))
    .delete();
}
