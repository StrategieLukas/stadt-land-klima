import { isSearchSourceType, readSearchSourceDocs, buildElectionDoc } from "./searchSources";
import { resolveSearchElection } from "./wahlcheckRoute";
import { readItems, readUsers } from "@directus/sdk";
import type { createDirectusServerClient } from "./directusServerClient";
import { cmsRows } from "./cmsValue";
import { STATIC_PAGES, visibleCmsPage, pagePath, pageSearchId } from "./extractContent";

type Hit = { id: string | number; type: string; url: string; requiresPublishedReport?: boolean | undefined };

/** Search is a cache, never an authority for publication or team-member visibility. */
export async function publicSearchHits<T extends Hit>(
  client: ReturnType<typeof createDirectusServerClient>,
  hits: T[],
): Promise<T[]> {
  const allowed = new Set<string>();
  const key = (hit: Hit) => `${hit.type}:${hit.id}:${hit.url}`;
  const rows = async (collection: string, filter: Record<string, unknown>, fields: string[]) =>
    cmsRows(await client.request(readItems(collection, { filter, fields, limit: -1 })));
  await Promise.all(
    [
      "page",
      "event",
      "article",
      "news_item",
      "measure",
      "member",
      "block",
      "static_page",
      "job",
      "climate_tool",
      "event_series",
      "tour",
      "tour_stop",
      "election",
      "team",
    ].map(async (type) => {
      const group = hits.filter((hit) => hit.type === type);
      if (!group.length) return;
      if (type === "static_page") {
        // Keep static documents in the index so removing a replacement takes effect immediately.
        const candidates = group.filter((hit) =>
          STATIC_PAGES.some((page) => page.id === hit.id && page.url === hit.url),
        );
        if (!candidates.length) return;
        const replacements = await rows(
          "pages",
          {
            status: { _eq: "published" },
            render_mode: { _eq: "replace" },
            slug: { _in: candidates.map((hit) => hit.url.slice(1)) },
          },
          ["id", "slug", "content_source", "markdown", "contents"],
        );
        const owners = replacements.filter((page) => page.content_source !== "markdown").map((page) => page.id);
        const blocks = owners.length
          ? await rows(
              "blocks",
              {
                status: { _eq: "published" },
                entity_type: { _eq: "pages" },
                field_name: { _eq: "content" },
                entity_uuid: { _in: owners },
              },
              ["entity_uuid"],
            )
          : [];
        for (const hit of candidates) {
          const replaced = replacements.some(
            (page) =>
              page.slug === hit.url.slice(1) &&
              (page.content_source === "markdown"
                ? typeof page.markdown === "string" && page.markdown.trim()
                : (!page.content_source && typeof page.contents === "string" && page.contents.trim()) ||
                  blocks.some((block) => block.entity_uuid === page.id)),
          );
          if (!replaced) allowed.add(key(hit));
        }
        return;
      }
      const ids = group.map((hit) => String(hit.id).slice(`${type}_`.length));
      if (group.some((hit) => !String(hit.id).startsWith(`${type}_`))) throw new Error("Invalid search identity");
      if (isSearchSourceType(type)) {
        const current = await readSearchSourceDocs(client, type, ids);
        for (const hit of group) {
          const doc = current.find((doc) => doc.id === hit.id && doc.url === hit.url);
          if (!doc) continue;
          if (
            type === "tour_stop" &&
            (typeof hit.requiresPublishedReport !== "boolean" ||
              (hit.requiresPublishedReport && !doc.requiresPublishedReport))
          )
            continue;
          allowed.add(key(hit));
        }
        return;
      }
      if (type === "election") {
        for (const hit of group) {
          const match = /^\/elections\/wahlcheck\/([a-z0-9-]{1,160})$/.exec(hit.url);
          if (!match?.[1]) continue;
          const selection = await resolveSearchElection(client, match[1]);
          if (!selection) continue;
          const doc = buildElectionDoc(selection);
          if (doc.id === hit.id && doc.url === hit.url) allowed.add(key(hit));
        }
        return;
      }
      if (type === "member") {
        const members = cmsRows(
          await client.request(
            readUsers({
              filter: { id: { _in: ids }, show_on_team_page: { _eq: true } },
              fields: ["id", "show_on_team_page"],
              limit: -1,
            }),
          ),
        );
        for (const hit of group)
          if (
            members.some(
              (member) =>
                member.show_on_team_page === true &&
                `member_${String(member.id)}` === hit.id &&
                hit.url === `/organisation#member-${String(member.id)}`,
            )
          )
            allowed.add(key(hit));
        return;
      }
      if (type === "block") {
        const blocks = await rows(
          "blocks",
          {
            uuid: { _in: ids },
            status: { _eq: "published" },
            field_name: { _eq: "content" },
            entity_type: { _in: ["pages", "news_items"] },
          },
          ["uuid", "entity_type", "entity_uuid", "status"],
        );
        for (const collection of ["pages", "news_items"]) {
          const children = blocks.filter((block) => block.status === "published" && block.entity_type === collection);
          if (!children.length) continue;
          const entities = children.map((block) => block.entity_uuid);
          const uuidEntities = entities.filter(
            (value): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(value),
          );
          const parents = await rows(
            collection,
            { status: { _eq: "published" }, _or: [{ id: { _in: uuidEntities } }, { slug: { _in: entities } }] },
            collection === "pages"
              ? ["id", "slug", "status", "content_source", "render_mode"]
              : ["id", "slug", "status"],
          );
          for (const hit of group)
            if (
              children.some(
                (block) =>
                  `block_${String(block.uuid)}` === hit.id &&
                  parents.some(
                    (parent) =>
                      parent.status === "published" &&
                      (collection !== "pages" || (visibleCmsPage(parent) && parent.content_source !== "markdown")) &&
                      (parent.id === block.entity_uuid || parent.slug === block.entity_uuid) &&
                      hit.url ===
                        `${collection === "news_items" ? "/news/" + String(parent.slug) : pagePath(String(parent.slug))}#block-${String(block.uuid)}`,
                  ),
              )
            )
              allowed.add(key(hit));
        }
        return;
      }
      if (type === "page") {
        const pages = await rows(
          "pages",
          { status: { _eq: "published" }, slug: { _in: ids.map((id) => id.replaceAll("__", "/")) } },
          ["slug", "status", "content_source", "render_mode"],
        );
        for (const hit of group)
          if (
            pages.some(
              (page) =>
                page.status === "published" &&
                visibleCmsPage(page) &&
                page.content_source !== "blokkli" &&
                pageSearchId(String(page.slug)) === hit.id &&
                pagePath(String(page.slug)) === hit.url,
            )
          )
            allowed.add(key(hit));
        return;
      }
      const collection = {
        event: "events",
        article: "articles",
        news_item: "news_items",
        measure: "measures",
        job: "job_offers",
      }[type];
      if (!collection) return;
      const filter =
        type === "measure"
          ? {
              status: { _eq: "published" },
              catalog_version: { hidden: { _eq: false }, isCurrentFrontend: { _eq: true } },
            }
          : { status: { _eq: "published" } };
      const published = await rows(collection, { ...filter, slug: { _in: ids } }, ["slug", "status"]);
      const prefix = {
        event: "/events",
        article: "/projects",
        news_item: "/news",
        measure: "/measures",
        job: "/jobs",
      }[type];
      for (const hit of group)
        if (
          published.some(
            (row) =>
              row.status === "published" &&
              `${type}_${String(row.slug)}` === hit.id &&
              new URL(hit.url, "https://search.invalid").pathname ===
                `${prefix}/${type === "job" ? encodeURIComponent(String(row.slug)) : String(row.slug)}`,
          )
        )
          allowed.add(key(hit));
    }),
  );
  return hits.filter((hit) => allowed.has(key(hit)));
}
