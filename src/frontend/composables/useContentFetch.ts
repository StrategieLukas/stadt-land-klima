import { createError, useNuxtApp } from "#app";
import { requestErrorStatus } from "~/shared/requestError";
import { CONTENT_LOCALE_QUERY, contentTranslationPolicy } from "~/shared/contentTranslation";

/** Capture Nuxt context during setup, then use this typed fetch in async callbacks too. */
export function useContentFetch(): typeof $fetch {
  const { $locale } = useNuxtApp();
  return $fetch.create({
    onRequest({ request, options }) {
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
