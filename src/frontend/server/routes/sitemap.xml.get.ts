import { defineEventHandler, setResponseHeader } from "h3";
import { SiteLayoutSchema } from "~/shared/contracts/navigation";
import { isPageSlug, pagePath } from "~/shared/pageRouting";
import { PUBLIC_NUXT_ROUTES } from "~/shared/publicRoutes";
import { canonicalUrl } from "~/shared/seo";
import { readProjectIndex } from "../utils/publicProjectIndex";
import { isProjectDestination } from "../utils/projectRecommendations";
import { readPublicClimateReferences } from "../utils/publicClimateReferences";

export default defineEventHandler(async (event) => {
  // Reuse the checked, published-only contract; never read authenticated editor content.
  const [{ pages }, references, projects] = await Promise.all([
    $fetch("/api/public/site-layout", { timeout: 5000 }).then((response) => SiteLayoutSchema.parse(response)),
    readPublicClimateReferences(),
    readProjectIndex(event),
  ]);
  const paths = new Set([
    ...PUBLIC_NUXT_ROUTES.map((route) => route.url),
    "/ki",
    ...pages.filter((page) => isPageSlug(page.slug)).map((page) => pagePath(page.slug)),
    ...references.municipalities.map((municipality) => municipality.path),
    ...references.measures.map((measure) => measure.path),
    ...projects.filter(isProjectDestination).map(({ slug }) => `/projects/${slug}`),
  ]);
  const origin = useRuntimeConfig().public.siteUrl;
  const urls = [...paths].map(
    (path) =>
      `<url><loc>${canonicalUrl(origin, path, {}).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;")}</loc></url>`,
  );
  setResponseHeader(event, "Content-Type", "application/xml; charset=utf-8");
  setResponseHeader(event, "Cache-Control", "public, max-age=300");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
});
