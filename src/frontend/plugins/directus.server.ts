import { publicTranslations } from "../server/utils/publicTranslations";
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
import { createDirectus, staticToken, rest, readTranslations, withOptions } from "@directus/sdk";
import resolveFullLocaleCode from "~/shared/resolveFullLocaleCode";
import { serviceBaseUrl } from "~/shared/serviceUrl";
import createTranslator from "~/shared/createTranslator";
import { translationMessages, TranslationsSchema } from "~/shared/i18n";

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
  const rows = await publicTranslations(
    locale,
    async () => {
      const directus = createDirectus(
        serviceBaseUrl(config.directusServerUrl, "http://directus:8055"),
        event ? { globals: { fetch: observeCmsFetch(event) } } : undefined,
      )
        .with(rest())
        .with(staticToken(config.directusFrontendServerToken));
      return TranslationsSchema.parse(
        await directus.request(
          withOptions(
            readTranslations({
              fields: ["language", "key", "value"],
              limit: -1,
              filter: { language: { _eq: locale } },
            }),
            { signal: AbortSignal.timeout(3000) },
          ),
        ),
      );
    },
    () => {
      if (event) requestLog(event, "warn", "nuxt.translations.unavailable");
    },
  );
  state.value = translationMessages(rows);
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
