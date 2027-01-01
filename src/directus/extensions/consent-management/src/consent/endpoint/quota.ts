import type { ApiExtensionContext } from "@directus/types";
import { RATE_LIMIT_CONFIG } from "../../../../../../frontend/server/utils/rateLimitConfig.ts";
export { consumeAccountQuota } from "../../../../shared/accountQuota.ts";

const windows = ["consent-accept", "newsletter-status", "newsletter-manage", "newsletter-confirmation"];
export const maxWindow = Math.max(...windows.map((key) => RATE_LIMIT_CONFIG[key]!.windowSeconds));

export async function pruneAccountQuotas(trx: ApiExtensionContext["database"]) {
  await trx("newsletter_requests")
    .where("created_at", "<", trx.raw("clock_timestamp() - ? * interval '1 second'", [maxWindow]))
    .delete();
}
