import { createError, useNuxtApp } from "#app";
import { requestErrorStatus } from "~/shared/requestError";
import { CONTENT_LOCALE_QUERY, contentTranslationPolicy } from "~/shared/contentTranslation";

/** Capture Nuxt context during setup, then use this typed fetch in async callbacks too. */
export function useContentFetch(): typeof $fetch {
  const { $locale, ssrContext } = useNuxtApp();
  const parentRequestId: unknown = ssrContext?.event.context.securityLogRequestId;
  return $fetch.create({
    onRequest({ request, options }) {
      // Nitro passes this context in-process. Only the server supplies the parent request ID.
      if (ssrContext && typeof request === "string" && request.startsWith("/api/public/")) {
        options.retry = 0;
        // Only this in-process read needs the same per-peer budget as a direct request.
        // Caddy overwrites X-Real-IP. The limiter ignores it outside trusted production deployments.
        if (request === "/api/public/landing-page") {
          const peer = ssrContext.event.node.req.headers["x-real-ip"];
          if (typeof peer === "string") options.headers.set("x-real-ip", peer);
        }
        if (typeof parentRequestId === "string")
          Object.assign(options, { context: { _platform: { parentRequestId } } });
      }
      if (typeof request === "string" && contentTranslationPolicy(request)) {
        options.query = { ...options.query, [CONTENT_LOCALE_QUERY]: $locale };
      }
    },
  });
}

/** Detail pages supply their own missing-record state. Other failures need Nuxt's error page on both SSR and navigation. */
export function throwContentPageFetchError(error: unknown) {
  if (!error) return;
  const statusCode = requestErrorStatus(error) ?? 502;
  if (statusCode !== 404) throw createError({ statusCode, cause: error, fatal: true });
}
