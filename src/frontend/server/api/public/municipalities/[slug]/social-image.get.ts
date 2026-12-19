import { sectorTitle } from "~/shared/contracts/sectors";
import { createError, defineEventHandler, getQuery, getRouterParam, setResponseHeader } from "h3";
import { loadMunicipalityPageData } from "~/server/utils/municipalityPageData";
import { createDirectusServerClient } from "~/server/utils/directusServerClient";
import { rateLimit } from "~/server/utils/rateLimit";
import { queryChoice, queryText } from "~/server/utils/publicQuery";
import { sendSocialImage, sectorArtwork, municipalityBackground } from "~/server/utils/socialRenderer";
import { previewPercent } from "~/shared/socialPreview";
import { seoMessages } from "~/shared/seoMessages";
import { isMunicipalityScoreComplete } from "~/shared/municipality-score-publishing";

export default defineEventHandler(async (event) => {
  setResponseHeader(event, "Cache-Control", "no-store");
  if (!(await rateLimit(event, "municipality-social-image")))
    throw createError({ statusCode: 429, statusMessage: "Too many requests" });
  const slug = getRouterParam(event, "slug") ?? "";
  const query = getQuery(event);
  if (!/^[a-z0-9-]{1,160}$/.test(slug) || Object.keys(query).some((key) => !["v", "lang"].includes(key)))
    throw createError({ statusCode: 400, statusMessage: "Invalid image request" });
  const locale = queryChoice(query.lang, ["de-DE", "en-GB", "it-IT"] as const, "de-DE") ?? "de-DE";
  const page = await loadMunicipalityPageData(createDirectusServerClient(), slug, queryText(query.v, 100));
  const score = page.directusData.municipalityScore;
  if (!score || !isMunicipalityScoreComplete(score) || score.municipality.status !== "published")
    throw createError({ statusCode: 404, statusMessage: "Assessment not found" });
  const labels = seoMessages[locale];
  const sectors = page.directusData.sectors ?? [];
  const [photo, items] = await Promise.all([
    municipalityBackground(score.municipality.image),
    Promise.all(
      sectors.map(async (sector) => ({
        label: sectorTitle(sector, locale).slice(0, 120),
        score: score.sector_scores[sector.id] ?? null,
        icon: sectors.length <= 12 ? await sectorArtwork(sector) : undefined,
      })),
    ),
  ]);
  return sendSocialImage(event, {
    section: "municipalities",
    photo,
    title: score.municipality.name.slice(0, 160),
    caption: labels["seo.preview.assessment"],
    assessment: {
      percent: previewPercent(score.score_total ?? 0, locale),
      catalog: labels["municipality.hero.catalog"].replace(":version", page.selectedCatalogVersion.name),
      sectors: items,
    },
  });
});
