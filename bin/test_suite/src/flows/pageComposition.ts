import { visitPage } from "../lib/browserPacing.js";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import type { Browser } from "playwright";
import type { DirectusClient } from "../lib/directus.js";
import type { TestConfig } from "../lib/config.js";
import { collectPublicPageErrors, newContext, waitForHydration } from "../lib/browser.js";

/** Only create temporary owners. Never modify a real landing page or its drafts. */
export async function assertPageComposition(admin: DirectusClient, config: TestConfig, browser: Browser) {
  const marker = config.runId;
  const nested = `campaign/${marker}`;
  const created: [string, string | number][] = [];
  const create = async (collection: string, data: Record<string, unknown>) => {
    const row = await admin.createItem<{ id: string | number }>(collection, data);
    created.push([collection, row.id]);
    return row.id;
  };
  const rendered = async (slug: string) => {
    const response = await fetch(`${config.frontendUrl}/${slug}`);
    assert.equal(response.status, 200, slug);
    const html = await response.text();
    const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/)?.[1];
    assert.ok(main, slug);
    return main;
  };
  try {
    await create("pages", {
      name: "Nested test",
      slug: nested,
      content_source: "markdown",
      markdown: `# ${marker}\n\n**bold** <script>alert(1)</script>`,
      status: "published",
    });
    await assert.rejects(create("pages", { name: "Duplicate", slug: nested, status: "published" }), /failed with 409/);
    await assert.rejects(
      create("pages", { name: "Reserved", slug: "elections/thesen/" + marker, status: "published" }),
      /failed with 400/,
    );
    const body = await rendered(nested);
    assert.ok(body.includes(`<h1>${marker}</h1>`) && body.includes("<strong>bold</strong>"));
    assert.ok(!body.includes("<script>"));
    const sitemap = await (await fetch(config.frontendUrl + "/sitemap.xml")).text();
    assert.equal(sitemap.split("/" + nested + "</loc>").length, 2);
    assert.ok(!sitemap.includes(encodeURIComponent(nested)));
    const candidates = ["projects/submit", "tools", "abschlussarbeiten"];
    const occupied = await admin.readItems<{ slug: string }>("pages", {
      filter: { slug: { _in: candidates } },
      fields: ["slug"],
    });
    const slug = candidates.find((path) => !occupied.some((row) => row.slug === path));
    if (!slug) return;
    const owner = await create("pages", {
      name: `Override ${marker}`,
      slug,
      content_source: "markdown",
      markdown: `**md-${marker}**`,
      status: "published",
    });
    const update = (data: Record<string, unknown>) => admin.updateItem("pages", owner, data);
    const standard = await rendered(slug);
    assert.ok(standard.includes("<h1") && !standard.includes(marker));
    await update({ render_mode: "replace", content_source: "blokkli" });
    assert.ok((await rendered(slug)).includes("<h1"), "An empty replacement keeps the coded content");
    await create("blocks", {
      uuid: randomUUID(),
      entity_type: "pages",
      entity_uuid: owner,
      field_name: "content",
      bundle: "heading",
      props: { text: `bk-${marker}` },
      options: { level: "h2" },
      status: "published",
    });
    for (const source of ["blokkli", "markdown"]) {
      const active = source === "markdown" ? "md-" : "bk-";
      const inactive = source === "markdown" ? "bk-" : "md-";
      for (const mode of ["prepend", "append", "replace"]) {
        await update({ content_source: source, render_mode: mode });
        const markup = await rendered(slug);
        const position = markup.indexOf(active + marker);
        const heading = markup.indexOf("<h1");
        assert.ok(position >= 0 && !markup.includes(inactive + marker), source + " " + mode);
        if (mode === "replace") assert.equal(heading, -1);
        else assert.ok(heading >= 0 && (mode === "prepend" ? position < heading : position > heading), mode);
      }
    }
    const context = await newContext(browser);
    try {
      const page = await context.newPage();
      const errors = collectPublicPageErrors(page);
      await visitPage(page, config.frontendUrl + "/" + slug, { waitUntil: "domcontentloaded" });
      await waitForHydration(page);
      assert.equal(await page.locator("main h1").count(), 0);
      assert.equal(await page.locator("main strong").textContent(), "md-" + marker);
      const navigate = async (path: string) =>
        page.evaluate(async (target) => {
          const root = document.querySelector("#nuxt-root") as Element & {
            __vue_app__: { config: { globalProperties: { $router: { push: (path: string) => Promise<unknown> } } } };
          };
          await root.__vue_app__.config.globalProperties.$router.push("/" + target);
        }, path);
      await navigate(nested);
      await page.getByRole("heading", { name: marker, exact: true }).waitFor();
      await navigate(slug);
      await page
        .locator("main strong")
        .filter({ hasText: "md-" + marker })
        .waitFor();
      assert.equal(await page.locator("main h1").count(), 0);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
    const blocks = await fetch(config.frontendUrl + "/api/public/blocks?entityType=pages&entityUuid=" + owner);
    assert.deepEqual(await blocks.json(), { blocks: [] });
    await update({ status: "draft" });
    assert.ok((await rendered(slug)).includes("<h1"));
  } finally {
    for (const [collection, id] of created.reverse()) await admin.deleteItem(collection, id);
  }
}
