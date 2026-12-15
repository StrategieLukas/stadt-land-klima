import { createError, useNuxtApp } from "#app";
import { requestErrorStatus } from "~/shared/requestError";
import { CONTENT_LOCALE_QUERY, contentTranslationPolicy } from "~/shared/contentTranslation";

/** Capture Nuxt context during setup, then use this typed fetch in async callbacks too. */
export function useContentFetch(): typeof $fetch {
  const { $locale, ssrContext } = useNuxtApp();
  const parentRequestId: unknown = ssrContext?.event.context.securityLogRequestId;
  return $fetch.create({
    onRequest({ request, options }) {
      // Nitro passes this context in-process. Never forward a request header or a browser-supplied ID.
      if (ssrContext && typeof request === "string" && request.startsWith("/api/public/")) {
        options.retry = 0;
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
