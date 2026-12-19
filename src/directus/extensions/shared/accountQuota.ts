import { randomUUID } from "node:crypto";
import type { ApiExtensionContext } from "@directus/types";
import { RATE_LIMIT_CONFIG } from "../../../frontend/server/utils/rateLimitConfig.ts";

// The caller serializes this account before debiting its independent sliding windows.
export async function consumeAccountQuota(
  trx: ApiExtensionContext["database"],
  user: string,
  limits: string[],
  table: "newsletter_requests" | "rating_document_requests" | "role_invitation_requests" = "newsletter_requests",
) {
  const clock = (await trx.raw("SELECT clock_timestamp() AS now")) as { rows: { now: Date }[] };
  const now = clock.rows[0]!.now;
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
