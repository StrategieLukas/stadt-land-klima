import { createItem, readItems } from "@directus/sdk";
import clearDirectusCache from "./tasks/shared/clearDirectusCache.ts";
import createDirectusClient from "./tasks/shared/createDirectusClient.ts";
import type { EditorDraftState } from "./tasks/shared/editorDraftState.ts";

const pageId = "6871a1c5-ec81-49b0-872b-cbe4889f04c1";
const blockId = "6a5a21a2-a85d-4c84-8f76-ad649cab646b";
const client = createDirectusClient<{
  pages: {
    id: string;
    name: string;
    status: string;
    slug: string;
    content_source: string;
    contents: string | null;
    markdown: string | null;
  }[];
  blocks: {
    id: number;
    uuid: string;
    entity_type: string;
    entity_uuid: string;
    field_name: string;
    bundle: string;
    props: Record<string, string>;
    options: Record<string, never>;
    status: string;
    sort_order: number;
  }[];
  edit_states: EditorDraftState[];
}>();

async function seedDonationPage() {
  const pages = await client.request(
    readItems("pages", {
      filter: { _or: [{ slug: { _eq: "spenden" } }, { id: { _eq: pageId } }] },
      fields: ["id", "slug", "status", "content_source", "contents", "markdown"],
      limit: 2,
    }),
  );
  // A renamed, unpublished or independently authored page must never be recreated.
  const page = pages[0];
  if (
    pages.length > 1 ||
    (page &&
      (page.id !== pageId ||
        page.slug !== "spenden" ||
        page.status !== "published" ||
        page.content_source !== "blokkli" ||
        page.contents ||
        page.markdown))
  )
    return;
  const filter = { entity_type: { _eq: "pages" }, entity_uuid: { _eq: pageId } };
  const [blocks, drafts] = await Promise.all([
    client.request(
      readItems("blocks", { filter: { _or: [filter, { uuid: { _eq: blockId } }] }, fields: ["id"], limit: 1 }),
    ),
    client.request(readItems("edit_states", { filter, fields: ["id"], limit: 1 })),
  ]);
  if (blocks.length || drafts.length) return;
  if (!page)
    await client.request(
      createItem("pages", {
        id: pageId,
        name: "Spenden",
        slug: "spenden",
        status: "published",
        content_source: "blokkli",
      }),
    );
  // Empty fields use the existing localized donation copy until edited.
  await client.request(
    createItem("blocks", {
      uuid: blockId,
      entity_type: "pages",
      entity_uuid: pageId,
      field_name: "content",
      bundle: "donation_page",
      props: { eyebrow: "", title: "", description: "" },
      options: {},
      status: "published",
      sort_order: 0,
    }),
  );
  await clearDirectusCache();
}
await seedDonationPage();
