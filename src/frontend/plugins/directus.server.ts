import { observeCmsFetch } from "../server/utils/publicCmsObservation";
import { requestLog } from "../server/utils/securityLogging";
import {
  defineNuxtPlugin,
  useCookie,
  useRequestHeaders,
  useRequestEvent,
  useRequestURL,
  useRuntimeConfig,
  useState,
} from "#app";
import { createDirectus, staticToken, rest, readTranslations } from "@directus/sdk";
import resolveFullLocaleCode from "~/shared/resolveFullLocaleCode";
import { serviceBaseUrl } from "~/shared/serviceUrl";
import createTranslator from "~/shared/createTranslator";
import { translationMessages, TranslationsSchema, type Locale } from "~/shared/i18n";

// Public interface strings only. The CMS and service identity are fixed for the
// life of this process. Never retain a request, a failed read or an empty result.
const dictionaries = new Map<Locale, { messages: Map<string, string>; expires: number }>();
const loading = new Map<Locale, Promise<Map<string, string>>>();

async function dictionary(locale: Locale, fetchRows: () => Promise<unknown>) {
  const cached = dictionaries.get(locale);
  if (cached && cached.expires > Date.now()) return cached.messages;
  const pending = loading.get(locale);
  if (pending) return pending;
  const request = fetchRows().then((rows) => translationMessages(TranslationsSchema.parse(rows)));
  loading.set(locale, request);
  try {
    const messages = await request;
    if (messages.size) dictionaries.set(locale, { messages, expires: Date.now() + 60_000 });
    return messages;
  } finally {
    loading.delete(locale);
  }
}

export default defineNuxtPlugin(async () => {
  const config = useRuntimeConfig();
  const embeddedWahlcheck = useRequestURL().pathname.startsWith("/embed/wahlcheck/");
  const locale = resolveFullLocaleCode(
    embeddedWahlcheck
      ? "de-DE"
      : useCookie<unknown>("slk_locale").value || useRequestHeaders(["accept-language"])["accept-language"],
  );
  useHead({ htmlAttrs: { lang: locale } });
  useState("slk-locale", () => locale).value = locale;
  useState("slk-machine-translations", () => config.contentTranslationEnabled).value = config.contentTranslationEnabled;
  const event = useRequestEvent();
  const state = useState<Map<string, string>>("directus-translations", () => new Map());
  try {
    const messages = await dictionary(locale, () => {
      const directus = createDirectus(
        serviceBaseUrl(config.directusServerUrl, "http://directus:8055"),
        event ? { globals: { fetch: observeCmsFetch(event) } } : undefined,
      )
        .with(rest())
        .with(staticToken(config.directusFrontendServerToken));
      return directus.request(
        readTranslations({ fields: ["key", "value"], limit: -1, filter: { language: { _eq: locale } } }),
      );
    });
    state.value = new Map(messages);
  } catch {
    state.value = new Map();
    if (event) requestLog(event, "warn", "nuxt.translations.unavailable");
  }
  const translator = createTranslator(state.value);
  return {
    provide: {
      appEnv: config.public.appEnv || "development",
      locale,
      t: translator.t,
      translateDynamic: translator.dynamic,
    },
  };
});
