import { isCodedPage, isPageSlug, pagePath } from "./pageRouting.ts";
import { staticSearchMessages } from "./staticSearchMessages.ts";

export { pagePath };

type SearchPage = {
  slug?: unknown;
  content_source?: unknown;
  render_mode?: unknown;
  markdown?: unknown;
  contents?: unknown;
  status?: unknown;
  name?: unknown;
};

// Meilisearch primary keys cannot contain path separators. Double underscores
// cannot occur in a valid CMS slug.
export function pageSearchId(slug: string) {
  return "page_" + slug.replaceAll("/", "__");
}

export function visibleCmsPage(page: SearchPage) {
  return (
    typeof page.slug === "string" &&
    isPageSlug(page.slug) &&
    (!isCodedPage(page.slug) || ["replace", "prepend", "append"].includes(String(page.render_mode)))
  );
}

export function pageSearchDocument(page: SearchPage) {
  const slug = page.slug;
  if (page.status !== "published" || typeof slug !== "string" || !visibleCmsPage(page)) return null;
  const text =
    page.content_source === "markdown" ? stripMd(page.markdown) : page.content_source ? "" : stripHtml(page.contents);
  if (!text) return null;
  return {
    id: pageSearchId(slug),
    type: "page" as const,
    title: (typeof page.name === "string" && page.name) || slug,
    text,
    url: pagePath(slug),
    meta: null,
  };
}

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
  donation_page: staticSearchMessages["de-DE"]["donate.page.eyebrow"],
  text: "Text",
  richtext: "Fließtext",
  heading: "Überschrift",
  hero: "Hero",
  campaign_story: "Kampagne",
  campaign_chapter: "Kapitel",
  campaign_map: "Karte",
  campaign_action: "Aktion",
  campaign_chart: "Diagramm",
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

function isBlockRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
export function extractBlockText(bundle: string, props: Record<string, unknown>, depth = 0): string {
  if (depth > 32) return "";
  const p = props;
  const parts: string[] = [];
  const add = (...vals: unknown[]) => {
    vals.forEach((value) => {
      if (typeof value === "string" || typeof value === "number") parts.push(String(value).trim());
    });
  };

  switch (bundle) {
    case "campaign_story":
    case "campaign_chapter": {
      add(p.title);
      const children = bundle === "campaign_story" ? p.chapters : p.blocks;
      if (Array.isArray(children))
        for (const child of children) {
          if (
            isBlockRecord(child) &&
            child.isVisible !== false &&
            typeof child.bundle === "string" &&
            isBlockRecord(child.props)
          )
            add(extractBlockText(child.bundle, child.props, depth + 1));
        }
      break;
    }
    case "campaign_chart":
      add(p.title);
      break;
    case "campaign_map":
      add(p.caption);
      break;
    case "campaign_action":
      add(p.label);
      break;
    case "text":
      parts.push(stripHtml(p.content));
      break;
    case "richtext":
      parts.push(stripMd(p.content));
      break;
    case "heading":
      add(p.text);
      break;
    case "donation_page":
      for (const messages of Object.values(staticSearchMessages)) {
        add(
          p.eyebrow || messages["donate.page.eyebrow"],
          p.title || messages["donate.page.title"],
          p.description || messages["donate.page.description"],
        );
      }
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
