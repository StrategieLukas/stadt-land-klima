const publicCollections = new Set([
  "articles",
  "blocks",
  "data_page_config",
  "event_reports",
  "events",
  "local_group_areas",
  "measure_catalog",
  "measures",
  "municipalities",
  "municipality_rating_updates",
  "municipality_scores",
  "navigation_config",
  "news_items",
  "pages",
  "ratings_measures",
  "sectors",
  "success_project_tour_stops",
  "success_project_tour_stops_articles",
  "success_project_tours",
  "website_settings",
]);

/** Use only the known public read target. Ignore IDs and every query parameter. */
export function publicCmsResource(path: string): string | undefined {
  const match = /(?:^|\/)(items\/([a-z_]+)|translations)(?=\/|$)/.exec(path.split(/[?#]/, 1)[0] ?? "");
  if (match?.[1] === "translations") return "translations";
  return match?.[2] && publicCollections.has(match[2]) ? match[2] : undefined;
}
