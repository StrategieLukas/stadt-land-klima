import { createDirectus, rest, staticToken } from "@directus/sdk";
import type { H3Event } from "h3";
import { observeCmsFetch } from "./publicCmsObservation";
import { requestLog } from "./securityLogging";

/** Only the server uses the private frontend identity. */
function serverCredentials(event?: H3Event) {
  const runtimeConfig = useRuntimeConfig();
  const directusUrl = runtimeConfig.directusServerUrl || "http://directus:8055";
  const token = runtimeConfig.directusFrontendServerToken as string | undefined;

  if (!token) {
    if (event) requestLog(event, "error", "nuxt.cms.configuration_failed", { failureKind: "configuration" });
    throw new Error("DIRECTUS_FRONTEND_SERVER_TOKEN is required for server-side Directus access.");
  }

  return { directusUrl, token };
}

export function createDirectusServerClient(event?: H3Event) {
  const { directusUrl, token } = serverCredentials(event);
  const options = event ? { globals: { fetch: observeCmsFetch(event) } } : undefined;
  return createDirectus(directusUrl, options).with(rest()).with(staticToken(token));
}

/** Feature-scoped schemas keep migrated queries checked without asserting SDK results. */
export function createTypedDirectusServerClient<Schema extends object>(event?: H3Event) {
  const { directusUrl, token } = serverCredentials(event);
  const options = event ? { globals: { fetch: observeCmsFetch(event) } } : undefined;
  return createDirectus<Schema>(directusUrl, options).with(rest()).with(staticToken(token));
}
