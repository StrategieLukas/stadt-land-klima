import type { Locale } from "./i18n";
import { PUBLIC_NUXT_ROUTES } from "./publicRoutes";
import { isPageSlug } from "./pageRouting";

export const fixedPreviewPaths = new Set<string>([...PUBLIC_NUXT_ROUTES.map((page) => page.url), "/spenden", "/ki"]);

/** Only public route identities can select content. No raw titles or asset URLs travel in the request. */
export function previewRoute(path: string) {
  if (fixedPreviewPaths.has(path)) return { kind: "static", path } as const;
  const detail =
    /^\/(news|events\/series|events|measures|projects\/tours|projects|municipalities|elections\/wahlcheck|elections|embed\/wahlcheck|data|regions)\/([a-z0-9-]{1,160})(?:\/([a-zA-Z0-9_-]{1,160}))?$/.exec(
      path,
    );
  if (detail) {
    const [, section, slug, child] = detail;
    if (
      !section ||
      !slug ||
      (slug === "thesen" && section === "elections") ||
      (section === "measures" && slug === "sectors")
    )
      return;
    if (child && section !== "projects/tours" && section !== "data") return;
    if (section === "regions" && !/^\d{2,12}$/.test(slug)) return;
    switch (section) {
      case "embed/wahlcheck":
      case "elections/wahlcheck":
        return { kind: "wahlcheck", slug } as const;
      case "projects/tours":
        return { kind: "tour", slug, child } as const;
      case "data":
        return { kind: "data", slug, child } as const;
      case "regions":
      case "news":
      case "measures":
      case "municipalities":
      case "elections":
      case "events":
      case "events/series":
      case "projects":
        return { kind: section, slug } as const;
    }
  }
  const slug = path.slice(1);
  if (path.startsWith("/") && slug !== "index" && isPageSlug(slug)) return { kind: "cms", slug } as const;
  return undefined;
}
export type PreviewRoute = NonNullable<ReturnType<typeof previewRoute>>;

export function pageImagePath(path: string, locale: Locale, version?: string) {
  const clean = path.replace(/\/+$/, "") || "/";
  const route = previewRoute(clean);
  if (!route || route.kind === "static") return staticImagePath(route?.path ?? "/", locale);
  const query = new URLSearchParams({ path: clean, lang: locale });
  if (route.kind === "measures" && version) query.set("v", version);
  return "/api/public/social-image?" + query.toString();
}

export function previewPercent(value: number, locale: Locale) {
  return new Intl.NumberFormat(locale, { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(
    Math.max(0, Math.min(100, value)) / 100,
  );
}

export function staticImagePath(path: string, locale: Locale) {
  return `/social/${locale}/${path.slice(1).replaceAll("/", "-") || "home"}.png`;
}
