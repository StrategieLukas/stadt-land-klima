export function stripHtml(input: unknown): string {
  const s = typeof input === "string" ? input : "";
  return (s || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function stripMd(input: unknown): string {
  const s = typeof input === "string" ? input : "";
  return (s || "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1") // [label](url) → label
    .replace(/[#*_`~>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const BUNDLE_LABELS: Record<string, string> = {
  text: "Text",
  richtext: "Fließtext",
  heading: "Überschrift",
  hero: "Hero",
  citation: "Zitat",
  stat: "Kennzahl",
  timeline: "Zeitstrahl",
  timeline_item: "Zeitleisten-Eintrag",
  button: "Schaltfläche",
  image: "Bild",
  video: "Video",
  progress_bar: "Fortschrittsbalken",
};

export function bundleLabel(bundle: string): string {
  return BUNDLE_LABELS[bundle] ?? bundle;
}

export function extractBlockText(bundle: string, props: Record<string, unknown>): string {
  const p = props;
  const parts: string[] = [];
  const add = (...vals: unknown[]) => {
    vals.forEach((value) => {
      if (typeof value === "string" || typeof value === "number") parts.push(String(value).trim());
    });
  };

  switch (bundle) {
    case "text":
      parts.push(stripHtml(p.content));
      break;
    case "richtext":
      parts.push(stripMd(p.content));
      break;
    case "heading":
      add(p.text);
      break;
    case "hero":
      add(p.title, p.subtitle);
      break;
    case "citation":
      add(p.quote, p.attribution);
      break;
    case "stat":
      add(p.label, p.description, p.value);
      break;
    case "timeline":
      add(p.title);
      break;
    case "timeline_item":
      add(p.title, p.description, p.date);
      break;
    case "button":
      add(p.label);
      break;
    case "image":
      add(p.caption, p.alt);
      break;
    case "video":
      add(p.caption);
      break;
    case "progress_bar":
      add(p.label, p.description);
      break;
    default:
      break;
  }

  return parts.filter(Boolean).join(" ");
}

export const MEASURE_DESC_FIELDS = [
  "description",
  "description_about",
  "description_benefit",
  "description_evaluation_criteria",
  "description_implementation",
  "description_legal",
  "description_funding",
  "description_verification",
] as const;

export function articleSearchFields(article: {
  slug: string;
  subtitle?: string | null;
  abstract?: string | null;
  article_text?: string | null;
}) {
  return {
    id: `article_${article.slug}`,
    type: "article" as const,
    text: [article.subtitle, stripMd(article.abstract), stripMd(article.article_text)].filter(Boolean).join(" "),
    url: `/projects/${article.slug}`,
    meta: null,
  };
}

export function measureSearchFields(
  measure: { slug: string; sector?: string | null } & Partial<Record<(typeof MEASURE_DESC_FIELDS)[number], unknown>>,
  catalogName?: string,
) {
  return {
    id: `measure_${measure.slug}`,
    type: "measure" as const,
    text: MEASURE_DESC_FIELDS.map((field) => stripHtml(measure[field]))
      .filter(Boolean)
      .join(" "),
    url: `/measures/${measure.slug}${catalogName ? `?v=${encodeURIComponent(catalogName)}` : ""}`,
    meta: measure.sector || null,
  };
}
