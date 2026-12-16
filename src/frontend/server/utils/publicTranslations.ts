import type { Locale, TranslationEntry } from "../../shared/i18n";

// Only the public UI dictionary is shared. Never cache personalized or preview content.
export function createPublicTranslations(now = Date.now) {
  const dictionaries = new Map<Locale, { updated: number; rows: TranslationEntry[] }>();
  const pending = new Map<Locale, Promise<TranslationEntry[]>>();
  return async (locale: Locale, read: () => Promise<TranslationEntry[]>, unavailable: () => void) => {
    const previous = dictionaries.get(locale);
    if (previous && now() - previous.updated < 15_000) return previous.rows;
    let request = pending.get(locale);
    if (!request) {
      request = read()
        .then((rows) => {
          if (!rows.length || rows.some((row) => row.language && row.language !== locale)) {
            throw new Error("Missing locale dictionary");
          }
          dictionaries.set(locale, { updated: now(), rows });
          return rows;
        })
        .finally(() => pending.delete(locale));
      pending.set(locale, request);
    }
    try {
      return await request;
    } catch {
      unavailable();
      return previous && now() - previous.updated < 600_000 ? previous.rows : [];
    }
  };
}

export const publicTranslations = createPublicTranslations();
