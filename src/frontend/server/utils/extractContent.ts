import {
  pageSearchDocument,
  pagePath,
  visibleCmsPage,
  pageSearchId,
  articleSearchFields,
  measureSearchFields,
  stripHtml,
  stripMd,
  bundleLabel,
  extractBlockText,
} from "../../shared/searchDocumentContent.ts";
import { PUBLIC_NUXT_ROUTES } from "../../shared/publicRoutes.ts";
import { staticSearchMessages } from "../../shared/staticSearchMessages.ts";
import { z } from "zod";

export { pagePath, visibleCmsPage, pageSearchId, stripHtml, stripMd, bundleLabel, extractBlockText };
const text = z
  .string()
  .nullish()
  .transform((value) => value ?? "");
const content = z.object({
  id: z.union([z.string(), z.number()]).optional(),
  slug: text,
  name: text,
  title: text,
  status: text,
  bio: text,
  first_name: text,
  last_name: text,
  show_on_team_page: z.boolean().optional(),
  teaser: text,
  contents: text,
  markdown: text,
  content_source: text,
  render_mode: text,
  description: text,
  event_type: text,
  subtitle: text,
  abstract: text,
  article_text: text,
  sector: text,
  description_about: text,
  description_benefit: text,
  description_evaluation_criteria: text,
  description_implementation: text,
  description_legal: text,
  description_funding: text,
  description_verification: text,
});
const blockContent = z.object({
  uuid: z.string(),
  bundle: z.string(),
  entity_uuid: z.string(),
  props: z
    .record(z.string(), z.unknown())
    .nullish()
    .transform((value) => value ?? {}),
});
export type SiteContentDoc = {
  id: string;
  type:
    | "block"
    | "page"
    | "event"
    | "article"
    | "measure"
    | "static_page"
    | "news_item"
    | "member"
    | "team"
    | "job"
    | "climate_tool"
    | "event_series"
    | "tour"
    | "tour_stop"
    | "election";
  title: string;
  text: string;
  url: string;
  meta: string | null;
  requiresPublishedReport?: boolean;
};

// Static (hardcoded Nuxt) pages that are not managed through Directus
export const STATIC_PAGES: Array<{ id: string; title: string; text: string; url: string; meta: string | null }> = [
  ...PUBLIC_NUXT_ROUTES.map((route) => ({
    id: route.id,
    title: staticSearchMessages["de-DE"][route.titleKey],
    text: [
      route.url,
      ...Object.values(staticSearchMessages).flatMap((messages) =>
        [route.titleKey, ...route.textKeys].map((key) => messages[key]),
      ),
    ].join(" "),
    url: route.url,
    meta: null,
  })),
];

export function buildMemberDoc(input: unknown): SiteContentDoc | null {
  const parsed = content.safeParse(input);
  if (!parsed.success) return null;
  const user = parsed.data;
  if (!user.show_on_team_page || user.id === undefined) return null;
  const name = [user.first_name, user.last_name].filter(Boolean).join(" ");
  if (!name) return null;
  return {
    id: `member_${user.id}`,
    type: "member",
    title: name,
    text: [name, stripHtml(user.bio || "")].filter(Boolean).join(" "),
    url: `/organisation#member-${user.id}`,
    meta: null,
  };
}

export function buildStaticPageDocs(): SiteContentDoc[] {
  return STATIC_PAGES.map((p) => ({ ...p, type: "static_page" as const }));
}

export function buildNewsItemDoc(input: unknown): SiteContentDoc | null {
  const parsed = content.safeParse(input);
  if (!parsed.success) return null;
  const item = parsed.data;
  if (item.status !== "published") return null;
  return {
    id: `news_item_${item.slug}`,
    type: "news_item",
    title: item.title || "",
    text: stripHtml(item.teaser || ""),
    url: `/news/${item.slug}`,
    meta: null,
  };
}

export function buildPageDoc(input: unknown): SiteContentDoc | null {
  const parsed = content.safeParse(input);
  if (!parsed.success) return null;
  return pageSearchDocument(parsed.data);
}

export function buildEventDoc(input: unknown): SiteContentDoc | null {
  const parsed = content.safeParse(input);
  if (!parsed.success) return null;
  const event = parsed.data;
  if (event.status !== "published") return null;
  return {
    id: `event_${event.slug}`,
    type: "event",
    title: event.title || "",
    text: stripHtml(event.description || ""),
    url: `/events/${event.slug}`,
    meta: event.event_type || null,
  };
}

export function buildArticleDoc(input: unknown): SiteContentDoc | null {
  const parsed = content.safeParse(input);
  if (!parsed.success) return null;
  const article = parsed.data;
  if (article.status !== "published") return null;
  return { ...articleSearchFields(article), title: article.title || "" };
}

export function buildMeasureDoc(input: unknown, catalogVersionName?: string): SiteContentDoc | null {
  const parsed = content.safeParse(input);
  if (!parsed.success) return null;
  const measure = parsed.data;
  if (measure.status !== "published") return null;
  return { ...measureSearchFields(measure, catalogVersionName), title: measure.name || "" };
}

export function buildBlockDoc(
  input: unknown,
  pageName: string,
  baseUrl = "",
  entitySlug?: string,
): SiteContentDoc | null {
  const parsed = blockContent.safeParse(input);
  if (!parsed.success) return null;
  const block = parsed.data;
  const text = extractBlockText(block.bundle, block.props);
  if (!text) return null;
  return {
    id: `block_${block.uuid}`,
    type: "block",
    title: pageName || block.entity_uuid,
    text,
    url: `${baseUrl ? baseUrl + "/" + (entitySlug ?? block.entity_uuid) : pagePath(entitySlug ?? block.entity_uuid)}#block-${block.uuid}`,
    meta: bundleLabel(block.bundle),
  };
}

const jobContent = z.object({
  slug: z.string().regex(/^[a-z0-9-]{1,160}$/),
  role_title: z.string().min(1),
  status: z.literal("published"),
  tasks: text,
  qualifications: text,
  benefits: text,
  organisation: z.object({ name: z.string() }).nullish(),
});

/** Index only the public description, never application URLs or contact details. */
export function buildJobDoc(input: unknown): SiteContentDoc | null {
  const parsed = jobContent.safeParse(input);
  if (!parsed.success) return null;
  const job = parsed.data;
  return {
    id: `job_${job.slug}`,
    type: "job",
    title: job.role_title,
    text: [job.organisation?.name, job.tasks, job.qualifications, job.benefits]
      .map((value) => stripHtml(stripMd(value)))
      .filter(Boolean)
      .join(" "),
    url: `/jobs/${encodeURIComponent(job.slug)}`,
    meta: job.organisation?.name ?? null,
  };
}
