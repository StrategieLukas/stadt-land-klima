import { PUBLIC_NUXT_ROUTES } from "./publicRoutes.ts";

export const pageModes = ["standard", "replace", "prepend", "append"] as const;
export const pageSources = ["blokkli", "markdown"] as const;
export type PageMode = (typeof pageModes)[number];

const fixedPages = new Set(PUBLIC_NUXT_ROUTES.map(({ url }) => url.slice(1)).filter(Boolean));
const reserved =
  /^(?:api|admin|backend|embed|login|logout|account|auth|ki|feedback|spenden-statt-schenken|wahl|wahlcheck|wahlen|assets|public|index)(?:\/|$)/;
const detailRoutes = /^(?:municipalities|measures|jobs|news|stats|events|data|projects|elections|regions)\//;

export function isCodedPage(slug: string): boolean {
  return fixedPages.has(slug);
}

/** Store relative paths. Only explicit public landing routes may shadow application routes. */
export function isPageSlug(slug: string): boolean {
  if (slug === "index" || isCodedPage(slug)) return true;
  return (
    slug.length <= 255 &&
    /^[a-z0-9-]{1,160}(?:\/[a-z0-9-]{1,160})*$/.test(slug) &&
    !reserved.test(slug) &&
    !detailRoutes.test(slug)
  );
}

export function pagePath(slug: string): string {
  return slug === "index" ? "/" : "/" + slug;
}

export function pagePlacement(slug: string, mode: PageMode, hasContent: boolean) {
  const coded = isCodedPage(slug);
  const showCms = !coded || (mode !== "standard" && hasContent);
  return { showCms, showCoded: coded && (!showCms || mode !== "replace"), codedFirst: mode === "append" };
}
