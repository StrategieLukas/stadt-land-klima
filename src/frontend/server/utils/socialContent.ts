import { createError } from "h3";
import { staticSearchMessages } from "../../shared/staticSearchMessages";
import { seoMessages } from "../../shared/seoMessages";
import { sectorTitle } from "../../shared/contracts/sectors";
import { CollectionSchema } from "../../shared/contracts/slz";
import { metadataText, socialAssetId } from "../../shared/seo";
import type { Locale } from "../../shared/i18n";
import type { PreviewRoute } from "../../shared/socialPreview";
import { normalizeDataPageConfig, isCollectionVisible } from "../../utils/dataPageVisibility";
import { fetchStadtlandzahl } from "./stadtlandzahl";
import { shareRaster } from "./jobShareAssets";
import { createDirectusServerClient } from "./directusServerClient";
import { resolvePublicWahlcheckRoute } from "./wahlcheckRoute";
import type { Card } from "./socialArtwork";

function missing(): never {
  throw createError({ statusCode: 404, statusMessage: "Public preview unavailable" });
}
async function editorial(
  section: string,
  title: string,
  caption: string,
  asset: Parameters<typeof socialAssetId>[0],
): Promise<Card> {
  const png = await shareRaster(socialAssetId(asset), "photo");
  return {
    section,
    title: metadataText(title, 140),
    caption: metadataText(caption, 100),
    photo: png ? "data:image/png;base64," + png.toString("base64") : undefined,
  };
}

/** Resolve every detail through its public reader, without browser cookies or editor credentials. */
export async function socialContent(
  route: Exclude<PreviewRoute, { kind: "static" }>,
  locale: Locale,
  version?: string,
): Promise<Card> {
  const copy = staticSearchMessages[locale];
  const seo = seoMessages[locale];
  const query = { contentLocale: locale };
  const slug = encodeURIComponent(route.slug);
  switch (route.kind) {
    case "cms": {
      const { page } = await $fetch(`/api/public/pages/${slug}`, { query });
      return { section: "cms", title: metadataText(page.name, 140) };
    }
    case "news": {
      const { item } = await $fetch(`/api/public/news/${slug}`, { query });
      if (item.is_tour_redirect) missing();
      return editorial("news", item.title, copy["news.title"], item.image);
    }
    case "events": {
      const { event } = await $fetch(`/api/public/events/${slug}`, { query });
      const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "Europe/Berlin" }).format(
        new Date(event.start_date),
      );
      return editorial("events", event.title, date, event.image);
    }
    case "events/series": {
      const { series } = await $fetch(`/api/public/event-series/${slug}`, { query });
      return editorial("events", series.title, copy["events.title"], series.cover_image);
    }
    case "projects": {
      const { article } = await $fetch(`/api/public/articles/${slug}`, { query });
      return editorial("projects", article.title, copy["projects.title"], article.image);
    }
    case "measures": {
      const { measure } = await $fetch(`/api/public/measures/${slug}`, { query: { ...query, v: version } });
      return editorial(
        "measures",
        measure.name,
        [seo["content_type.measure"], measure.sectorDetails ? sectorTitle(measure.sectorDetails, locale) : null]
          .filter(Boolean)
          .join(" · "),
        measure.image,
      );
    }
    case "tour": {
      const { series } = await $fetch("/api/public/tour-detail", { query: { ...query, slug } });
      if (!series) missing();
      if (!route.child) return editorial("tour", series.title, seo["seo.preview.tour"], series.cover_image);
      const { stops } = await $fetch("/api/public/tour-stops-by-tour", { query: { ...query, tourId: series.id } });
      const stop = stops.find((stop) => stop.slug === route.child);
      if (!stop) missing();
      const report = stop.report_status === "published";
      return editorial(
        "tour",
        (report && stop.report_title) || stop.title,
        series.title,
        (report ? stop.image : null) ?? stop.itinerary_image,
      );
    }
    case "wahlcheck": {
      const { municipality, election } = await resolvePublicWahlcheckRoute(createDirectusServerClient(), slug);
      return {
        section: "elections",
        title: metadataText(election.descriptor || municipality.name, 140),
        caption: seo["seo.preview.wahlcheck"],
      };
    }
    case "municipalities":
    case "elections": {
      const { municipalities } = await $fetch("/api/public/area-municipalities", {
        query: /^\d{2,12}$/.test(slug) ? { ars: slug } : { slugs: slug },
      });
      const municipality = municipalities.find(
        (row) => row.status === "published" && (row.slug === slug || row.ars === slug),
      );
      const name = municipality?.name || (await $fetch("/api/area-by-slug", { query: { slug } }))?.name;
      if (!name) return { section: "municipalities", title: seo["seo.preview.municipality"] };
      return editorial(
        route.kind,
        name,
        seo[route.kind === "elections" ? "seo.preview.guide" : "seo.preview.municipality"],
        municipality?.image,
      );
    }
    case "regions":
    case "data": {
      const area = await $fetch("/api/area-by-slug", { query: { slug } });
      if (!area) return { section: "data", title: copy["data.overview.title"] };
      const name = metadataText(area.name, 100);
      if (route.kind === "data" && route.child) {
        const { config } = await $fetch("/api/public/data-page-config");
        const settings = normalizeDataPageConfig(config);
        if (settings.under_construction || !isCollectionVisible(route.child, settings)) missing();
        const result = CollectionSchema.safeParse(
          await fetchStadtlandzahl(`/api/collections/${route.child}/`, { timeout: 3000 }).catch(() => null),
        );
        if (!result.success) return { section: "data", title: name, caption: copy["data.overview.title"] };
        const product = result.data;
        if (product.id !== route.child) missing();
        const title =
          product.title[locale] ||
          (locale === "en-GB" && product.title["en-US"]) ||
          product.title["de-DE"] ||
          copy["data.overview.title"];
        return { section: "data", title: metadataText(title, 140), caption: name };
      }
      return {
        section: route.kind,
        title: name,
        caption: route.kind === "regions" ? area.prefix : copy["data.overview.title"],
      };
    }
  }
}
