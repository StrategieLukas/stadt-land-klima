const publicCollections = new Set([
  "articles",
  "blocks",
  "event_reports",
  "events",
  "measure_catalog",
  "measures",
  "municipalities",
  "navigation_config",
  "news_items",
  "pages",
  "success_project_tour_stops",
  "success_project_tours",
  "website_settings",
]);

/** Use only the known public read target. Ignore IDs and every query parameter. */
export function publicCmsResource(path: string): string | undefined {
  const match = /(?:^|\/)(items\/([a-z_]+)|translations)(?=\/|$)/.exec(path.split(/[?#]/, 1)[0] ?? "");
  if (match?.[1] === "translations") return "translations";
  return match?.[2] && publicCollections.has(match[2]) ? match[2] : undefined;
}
