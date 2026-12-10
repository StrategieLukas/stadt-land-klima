import { escapeUTF8 } from "entities";
import MarkdownIt from "markdown-it";
import type { z } from "zod";
import { ProjectListSchema } from "../../shared/contracts/content";
import { PROJECT_FEED_PATH, PROJECT_FEED_TYPE } from "../../shared/projectFeed";
import { routeSlug } from "../../shared/routeValues";
import { canonicalUrl, metadataText, metadataTitle } from "../../shared/seo";
import { seoMessages } from "../../shared/seoMessages";
import { staticSearchMessages } from "../../shared/staticSearchMessages";

export const ProjectFeedItemSchema = ProjectListSchema.pick({
  id: true,
  slug: true,
  title: true,
  abstract: true,
  date_created: true,
});
type ProjectFeedItem = z.output<typeof ProjectFeedItemSchema>;

const markdown = new MarkdownIt({ html: true });

function xml(text: string): string {
  return escapeUTF8(text.replace(/[\uFFFE\uFFFF]/gu, ""));
}

export function renderProjectFeed(projects: readonly ProjectFeedItem[], siteUrl: string): string {
  const projectIndex = canonicalUrl(siteUrl, "/projects", {});
  const feedUrl = canonicalUrl(siteUrl, PROJECT_FEED_PATH, {});
  const items = projects.flatMap((project) => {
    const slug = routeSlug(project.slug);
    const title = metadataText(project.title.slice(0, 1000), 200);
    if (!slug || slug === "submit" || !title) return [];

    const url = canonicalUrl(siteUrl, `/projects/${slug}`, {});
    const summary = metadataText(markdown.render(project.abstract?.slice(0, 10_000) ?? ""), 500);
    const created = Date.parse(project.date_created ?? "");
    return [
      `    <item>
      <title>${xml(title)}</title>
      <link>${xml(url)}</link>
      <guid isPermaLink="false">${xml(`${projectIndex}#${project.id}`)}</guid>${
        Number.isFinite(created) ? `\n      <pubDate>${new Date(created).toUTCString()}</pubDate>` : ""
      }${
        // RSS descriptions can be rendered as HTML. Encode the excerpt for both HTML and XML.
        summary ? `\n      <description>${xml(escapeUTF8(summary))}</description>` : ""
      }
    </item>`,
    ];
  });

  const title = metadataTitle(staticSearchMessages["de-DE"]["projects.title"]);
  const description = seoMessages["de-DE"]["seo.projects.description"];
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${xml(title)}</title>
    <link>${xml(projectIndex)}</link>
    <description>${xml(description)}</description>
    <language>de-DE</language>
    <atom:link href="${xml(feedUrl)}" rel="self" type="${PROJECT_FEED_TYPE}" />
${items.join("\n")}
  </channel>
</rss>\n`;
}
