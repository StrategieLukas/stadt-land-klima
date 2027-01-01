import { createItem, customEndpoint, readItems, readUsers } from "@directus/sdk";
import createDirectusClient, { directusUrl } from "./tasks/shared/createDirectusClient.ts";
import { nrwCampaign, source } from "./tasks/special/nrw2027.ts";

const email = process.env.CAMPAIGN_EDITOR_EMAIL;
const local = process.argv.includes("--local-fixture");
if (!email || (local && !["localhost", "127.0.0.1"].includes(new URL(directusUrl).hostname)))
  throw new Error("Specify CAMPAIGN_EDITOR_EMAIL. Local fixtures require a loopback Directus endpoint.");
type Page = Omit<typeof source, "content_source" | "markdown"> & {
  content_source: string | null;
  markdown: string | null;
};
const client = createDirectusClient<{
  pages: Page[];
  blocks: { id: number; entity_type: string; entity_uuid: string }[];
  edit_states: {
    id: number;
    entity_type: string;
    entity_uuid: string;
    entity_bundle: string;
    owner: string;
    owner_name: string;
    draft_blocks: unknown;
    mutations: unknown;
    current_index: number;
    base_revision: string;
  }[];
}>();
const [owner] = await client.request(
  readUsers({
    filter: { email: { _eq: email }, status: { _eq: "active" } },
    fields: ["id", "first_name", "last_name"],
  }),
);
if (!owner) throw new Error("Unknown or inactive editor");
const draft = nrwCampaign();
const candidates = await client.request(
  readItems("pages", {
    filter: { _or: [{ slug: { _eq: source.slug } }, { id: { _eq: source.id } }] },
    limit: 2,
    fields: ["id", "slug", "status", "render_mode", "content_source", "contents", "markdown", "name"],
  }),
);
if (!candidates.length && local) candidates.push(await client.request(createItem("pages", source)));
const [page] = candidates;
if (
  candidates.length !== 1 ||
  !page ||
  page.slug !== source.slug ||
  page.status !== "published" ||
  page.content_source ||
  page.markdown ||
  page.render_mode !== "standard" ||
  page.contents !== source.contents
)
  throw new Error("Missing page or changed source. Review the current page before preparing a draft.");
const filter = { entity_type: { _eq: "pages" }, entity_uuid: { _eq: page.id } };
const existing = await Promise.all([
  client.request(readItems("blocks", { filter, fields: ["id"], limit: 1 })),
  client.request(readItems("edit_states", { filter, fields: ["id"], limit: 1 })),
]);
if (existing.some((items) => items.length)) throw new Error("Existing blocks or editor state preserved.");
const { revision, blocks } = await client.request(
  customEndpoint<{ revision: string; blocks: unknown[] }>({
    method: "GET",
    path: "/blokkli-persistence/state",
    params: { entity_type: "pages", entity_uuid: page.id, field_name: "content" },
  }),
);
if (!revision || blocks.length) throw new Error("Expected an empty, revisioned page");
await client.request(
  createItem("edit_states", {
    entity_type: "pages",
    entity_uuid: page.id,
    entity_bundle: "page",
    owner: owner.id,
    owner_name: [owner.first_name, owner.last_name].filter(Boolean).join(" "),
    draft_blocks: draft,
    base_revision: revision,
    current_index: 0,
    mutations: [
      { pluginId: "campaign", plugin: { label: page.name }, timestamp: String(Math.floor(Date.now() / 1000)) },
    ],
  }),
);
console.info(`Prepared draft /${page.slug}?blokkliPreview=${page.id}`);
