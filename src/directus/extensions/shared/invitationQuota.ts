import { randomUUID } from "node:crypto";
import type { Accountability, ApiExtensionContext } from "@directus/types";
import { RATE_LIMIT_CONFIG } from "../../../frontend/server/utils/rateLimitConfig.ts";

type Database = ApiExtensionContext["database"];
const table = "role_invitation_requests";
const weekly = RATE_LIMIT_CONFIG["role-invitation"]!;
const daily = RATE_LIMIT_CONFIG["role-invitation-admin"]!;

// Call inside a transaction with the original caller, before granting service
// privileges. Keep one history across entry points and changes of duties.
// Return seconds until the entire batch fits, or zero after reserving it.
export async function reserveInvitations(db: Database, actor: Accountability, count = 1): Promise<number> {
  if (!actor.user || actor.share || !Number.isSafeInteger(count) || count < 1)
    throw new Error("Missing invitation sender or recipients");
  const { max, windowSeconds } = actor.admin === true ? daily : weekly;
  if (count > max) return windowSeconds;
  const subject = "role-invitation:" + actor.user;
  await db.raw("SELECT pg_advisory_xact_lock(hashtext(?), hashtext(?))", ["role-invitation-rate", subject]);
  const clock = (await db.raw("SELECT clock_timestamp() AS now")) as { rows: { now: Date }[] };
  const now = clock.rows[0]!.now;
  const cutoff = new Date(now.getTime() - windowSeconds * 1000);
  // The same table holds much shorter dashboard and role-list windows.
  await db(table)
    .where("created_at", "<=", new Date(now.getTime() - weekly.windowSeconds * 1000))
    .delete();
  const blocking = await db(table)
    .where({ subject })
    .where("created_at", ">", cutoff)
    .orderBy("created_at", "desc")
    .offset(max - count)
    .first("created_at");
  if (blocking) return Math.ceil((blocking.created_at.getTime() - cutoff.getTime()) / 1000);
  await db(table).insert(Array.from({ length: count }, () => ({ id: randomUUID(), subject, created_at: now })));
  return 0;
}
