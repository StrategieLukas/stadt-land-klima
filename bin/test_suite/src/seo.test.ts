import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync, readdirSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as preview from "../../../src/frontend/shared/socialPreview.js";
import * as seo from "../../../src/frontend/shared/seo.js";
import { seoMessages } from "../../../src/frontend/shared/seoMessages.js";
import type { EditorBlock } from "../../../src/frontend/shared/editorBlocks.js";
import type { Locale } from "../../../src/frontend/shared/i18n.js";

const frontend = createRequire(new URL("../../../src/frontend/package.json", import.meta.url));
const vue = frontend("vue") as typeof import("../../../src/frontend/node_modules/vue/dist/vue.d.mts");
const unhead = frontend(
  "@unhead/vue",
) as typeof import("../../../src/frontend/node_modules/@unhead/vue/dist/index.d.mts");
const { createHead, renderSSRHead } = frontend(
  "@unhead/vue/server",
) as typeof import("../../../src/frontend/node_modules/@unhead/vue/dist/server.d.mts");
const { renderToString } = frontend(
  "@vue/server-renderer",
) as typeof import("../../../src/frontend/node_modules/@vue/server-renderer/dist/server-renderer.d.ts");

function loadComposables(
  route: { path: string; query: Record<string, unknown> },
  locale: Locale,
  noindexPath: string | null,
) {
  const source = readFileSync(new URL("../../../src/frontend/composables/usePageSeo.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const module = { exports: {} as { useSiteSeo(): void; usePageSeo(options: unknown): void } };
  const dependencies: Record<string, unknown> = {
    vue,
    "#imports": {
      ...unhead,
      useRoute: () => route,
      useState: () => vue.ref(noindexPath),
      useRuntimeConfig: () => ({
        public: { siteUrl: "https://future.stadt-land-klima.de", clientDirectusUrl: "/backend" },
      }),
      useNuxtApp: () => ({ $locale: locale, $t: (key: string) => key }),
    },
    "~/shared/seo": seo,
    "~/shared/seoMessages": { seoMessages },
    "~/shared/socialPreview": preview,
  };
  runInNewContext(compiled.outputText, {
    module,
    exports: module.exports,
    URL,
    URLSearchParams,
    require: (name: string) => {
      assert.ok(Object.hasOwn(dependencies, name), `Unexpected import ${name}`);
      return dependencies[name];
    },
  });
  return module.exports;
}

async function renderMetadata(
  path: string,
  options: unknown = {},
  locale: Locale = "de-DE",
  query: Record<string, unknown> = {},
  noindexPath: string | null = null,
) {
  const head = createHead();
  head.push({ link: [{ rel: "stylesheet", href: "/app.css" }], style: [{ textContent: "x".repeat(40_000) }] });
  const hooks = loadComposables({ path, query }, locale, noindexPath);
  const page = {
    setup() {
      hooks.usePageSeo(options);
      return () => vue.h("main", "Public page");
    },
  };
  const app = vue.createSSRApp({
    setup() {
      hooks.useSiteSeo();
      return () => vue.h(page);
    },
  });
  app.use(head);
  await renderToString(app);
  return (await renderSSRHead(head)).headTags;
}

function meta(html: string, key: string): string {
  const tags = html.match(/<meta\b[^>]+>/g) ?? [];
  const matches = tags.filter((tag) => tag.includes(`="${key}"`));
  assert.equal(matches.length, 1, `Exactly one ${key}`);
  return (matches[0]?.match(/content="([^"]*)"/)?.[1] ?? "").replaceAll("&amp;", "&");
}

test("crawler SSR includes localized, deduplicated previews without JavaScript or CMS translations", async () => {
  for (const locale of ["de-DE", "en-GB", "it-IT"] as const) {
    const html = await renderMetadata("/", {}, locale);
    assert.ok(
      html.indexOf('property="og:title"') < html.indexOf('rel="stylesheet"'),
      "Crawler metadata precedes large styles/preloads",
    );
    assert.equal(meta(html, "description"), seoMessages[locale]["seo.description"]);
    assert.equal(meta(html, "og:description"), meta(html, "description"));
    assert.equal(meta(html, "twitter:description"), meta(html, "description"));
    assert.equal(meta(html, "og:title"), `${seoMessages[locale]["seo.title"]} - ${seo.SITE_NAME}`);
    assert.equal(meta(html, "twitter:title"), meta(html, "og:title"));
    assert.equal(meta(html, "og:locale"), locale.replace("-", "_"));
    assert.equal(meta(html, "og:image"), `https://future.stadt-land-klima.de/social/${locale}/home.png`);
    assert.equal(meta(html, "twitter:card"), "summary_large_image");
    assert.ok(!html.includes("Description") && !html.includes("seo.description"));
  }
});

test("public detail SSR uses checked CMS text and a same-origin generated image with matching canonical and OG URLs", async () => {
  const html = await renderMetadata(
    "/news/klimaschutz/",
    {
      title: "Klimaschutz & Kommunen",
      description: "<p>Mehr <strong>Klimaschutz</strong>.</p><p>Jetzt mitmachen!</p>",
      type: "article",
    },
    "de-DE",
    { utm_source: "telegram", v: "2026" },
  );
  assert.match(html, /<title>Klimaschutz &(?:amp;)? Kommunen - Stadt.Land.Klima!<\/title>/);
  assert.equal(meta(html, "og:title"), "Klimaschutz & Kommunen - Stadt.Land.Klima!");
  assert.equal(meta(html, "description"), "Mehr Klimaschutz. Jetzt mitmachen!");
  assert.equal(meta(html, "og:type"), "article");
  assert.equal(meta(html, "og:url"), "https://future.stadt-land-klima.de/news/klimaschutz?v=2026");
  assert.match(html, /rel="canonical" href="https:\/\/future.stadt-land-klima.de\/news\/klimaschutz\?v=2026"/);
  assert.equal(
    meta(html, "og:image"),
    "https://future.stadt-land-klima.de/api/public/social-image?path=%2Fnews%2Fklimaschutz&lang=de-DE",
  );
  assert.equal(meta(html, "og:image:width"), "1200");
  assert.equal(meta(html, "twitter:card"), "summary_large_image");
});

test("section defaults and isolated requests do not reuse another page's title or image", async () => {
  const [projects, news] = await Promise.all([
    renderMetadata("/projects", { title: "Projekte" }),
    renderMetadata("/news", { title: "Neuigkeiten" }),
  ]);
  assert.equal(meta(projects, "description"), seoMessages["de-DE"]["seo.projects.description"]);
  assert.equal(meta(news, "description"), seoMessages["de-DE"]["seo.news.description"]);
  assert.equal(meta(news, "og:title"), "Neuigkeiten - Stadt.Land.Klima!");
});

test("preview/candidate URLs emit no canonical or secret-bearing social identifiers and only generic sharing text", async () => {
  for (const [path, query] of [
    ["/elections/thesen/secret-token", {}],
    ["/news/draft", { preview: "secret-token" }],
    ["/news/draft", { blokkliPreview: "1" }],
  ] as const) {
    const html = await renderMetadata(
      path,
      { title: "Private draft title", description: "Private draft prose" },
      "de-DE",
      query,
    );
    assert.equal(meta(html, "robots"), "noindex, nofollow, noarchive");
    assert.equal(meta(html, "og:title"), seo.SITE_NAME);
    assert.equal(meta(html, "og:image"), "https://future.stadt-land-klima.de/social/de-DE/home.png");
    assert.equal(meta(html, "og:description"), seoMessages["de-DE"]["seo.description"]);
    assert.ok(
      !html.includes('rel="canonical"') &&
        !html.includes('property="og:url"') &&
        !html.includes("secret-token") &&
        !html.includes("Private draft prose"),
    );
  }
});

test("a mapped municipality 404 emits noindex and omits the canonical link", async () => {
  const path = "/municipalities/stadtkreis-stuttgart";
  const missing = await renderMetadata(path, {}, "de-DE", {}, path);
  const known = await renderMetadata("/municipalities/kreisfreie-stadt-kiel", {}, "de-DE", {}, path);
  assert.equal(meta(missing, "robots"), "noindex, nofollow, noarchive");
  assert.doesNotMatch(missing, /rel="canonical"/);
  assert.match(meta(known, "robots"), /^index, follow/);
  assert.match(known, /rel="canonical"/);
});

test("metadata prose preserves Unicode and word boundaries while discarding markup, scripts and CMS placeholders", () => {
  assert.equal(
    seo.metadataText(
      "<p>Äußere Wärme &amp; Klimaschutz</p><script>secret()</script><p>[[[ONBOARDING_BOX]]] für Kommunen</p>",
    ),
    "Äußere Wärme & Klimaschutz für Kommunen",
  );
  const value = seo.metadataText("🌍 Kommunaler Klimaschutz ".repeat(40));
  assert.ok(Array.from(value).length <= 180 && value.endsWith("…") && !value.includes("\ufffd"));
  assert.equal(seo.metadataText('<img src="x" onerror="alert(1)">'), "");
  assert.equal(seo.metadataTitle(seo.SITE_NAME), seo.SITE_NAME);
  assert.equal(seo.metadataTitle("Klimawahlcheck - Stadt.Land.Klima"), `Klimawahlcheck - ${seo.SITE_NAME}`);
  assert.equal(seo.metadataTitle(`Titel - ${seo.SITE_NAME}`), `Titel - ${seo.SITE_NAME}`);
});

test("CMS pages derive summaries from prose blocks, ignoring actions, embeds, forms and private references", () => {
  const blocks = [
    { bundle: "button", props: { label: "Login" } },
    {
      bundle: "container",
      props: { blocks: [{ bundle: "richtext", props: { content: "<p>Gemeinsam Klimaschutz gestalten.</p>" } }] },
    },
    { bundle: "form", props: { description: "Private form introduction" } },
  ] as EditorBlock[];
  assert.equal(seo.contentDescription(null, blocks), "Gemeinsam Klimaschutz gestalten.");
  assert.equal(seo.contentDescription("<p>Legacy content</p>", blocks), "Legacy content");
});

test("canonical origins and raster URLs reject credentials, arbitrary asset URLs and query injection", () => {
  assert.equal(seo.resolveSiteOrigin("https://user:secret@example.com"), "https://stadt-land-klima.de");
  assert.equal(seo.resolveSiteOrigin("javascript:alert(1)"), "https://stadt-land-klima.de");
  assert.equal(
    seo.canonicalUrl("https://stadt-land-klima.de", "//evil.example/path", { token: "secret", v: ["2025", "2026"] }),
    "https://stadt-land-klima.de//evil.example/path",
  );
  assert.equal(seo.socialAssetId("https://evil.example/private?token=secret"), undefined);
  const id = "56a814bb-fac4-4b80-88d7-a6fc8bd71580";
  assert.equal(seo.socialAssetId({ id, type: "image/svg+xml" }), undefined);
  assert.equal(seo.socialAssetId({ id, type: "image/png" }), id);
});

test("every Nuxt page has an explicit preview family or a documented exclusion", () => {
  const excluded = new Set([
    "backend",
    "feedback",
    "spenden-statt-schenken",
    "stats/[ars]",
    "measures/sectors",
    "measures/sectors/[sector]",
    "elections/thesen/[[access_token]]",
    "jobs/[slug]",
  ]);
  const pages = readdirSync(new URL("../../../src/frontend/pages/", import.meta.url), {
    recursive: true,
    encoding: "utf8",
  }).filter((path) => path.endsWith(".vue"));
  for (const file of pages) {
    const name = file.replace(/\.vue$/, "").replace(/(^|\/)index$/, "");
    if (excluded.has(name)) continue;
    const path =
      "/" +
      name
        .replace("[...slug]", "about/team")
        .replace("[ars]", "12345")
        .replace(/\[\w+\]/g, "example");
    const route = preview.previewRoute(path);
    assert.ok(route, path);
    if (name === "[...slug]") assert.equal(route.kind, "cms");
    else if (!name.includes("[")) assert.equal(route.kind, "static", path);
    else assert.ok(!["static", "cms"].includes(route.kind), path);
  }
  for (const path of [
    "https://evil.example",
    "//evil.example",
    "/news/example#token",
    "/elections/thesen",
    "/elections/thesen/secret",
    "/backend",
    "/data/../news",
    "/projects/foo/bar",
    "/admin/secret",
  ])
    assert.equal(preview.previewRoute(path), undefined, path);
});

test("card metadata preserves selected catalogues and excludes private query data", async () => {
  const html = await renderMetadata("/measures/solar", { catalogue: "v1.0" }, "it-IT", {
    utm_source: "sentinel",
    v: "v1.0",
  });
  const url = new URL(meta(html, "og:image"));
  assert.equal(url.searchParams.get("v"), "v1.0");
  assert.equal(new URL(meta(html, "og:url")).searchParams.get("v"), "v1.0");
  assert.equal(url.searchParams.get("lang"), "it-IT");
  assert.equal(meta(html, "twitter:image"), url.href);
  assert.equal(meta(html, "og:image:type"), "image/png");
  assert.equal(meta(html, "og:image:height"), "630");
  assert.ok(!html.includes("sentinel"));
  const wahl = await renderMetadata("/elections/wahlcheck/example", {}, "de-DE", { share: "secret" });
  assert.ok(!wahl.includes("secret"));
});
