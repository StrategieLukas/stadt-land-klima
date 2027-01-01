import { visitPage } from "./lib/browserPacing.js";
import assert from "node:assert/strict";
import { launchBrowser, waitForHydration } from "./lib/browser.js";
import { ProjectListSchema, NewsListSchema, EventSchema } from "../../../src/frontend/shared/contracts/content.js";
import { SiteLayoutSchema } from "../../../src/frontend/shared/contracts/navigation.js";
import {
  MeasureSchema,
  MunicipalitySchema,
  TeamIdentitySchema,
  StatisticsSchema,
} from "../../../src/frontend/shared/contracts/municipality.js";
import { CatalogSchema } from "../../../src/frontend/shared/contracts/search.js";
import { fixedPreviewPaths, staticImagePath } from "../../../src/frontend/shared/socialPreview.js";
import { locales } from "../../../src/frontend/shared/i18n.js";
import { isPageSlug, pagePath } from "../../../src/frontend/shared/pageRouting.js";
import { routeSlug } from "../../../src/frontend/shared/routeValues.js";

/** Read-only acceptance against the actual Nuxt server, including JS-disabled crawler requests. */
const target = new URL(process.argv[2] ?? "http://localhost:8080");
assert.ok(["http:", "https:"].includes(target.protocol) && !target.username && !target.password);
const base = target.origin;
const browser = await launchBrowser(true);
const crawler = await browser.newContext({
  javaScriptEnabled: false,
  locale: "de-DE",
  userAgent: "TelegramBot (like TwitterBot)",
  serviceWorkers: "block",
});
try {
  const page = await crawler.newPage();
  for (const locale of locales) {
    for (const path of fixedPreviewPaths) {
      const url = staticImagePath(path, locale);
      const response = await crawler.request.get(base + url);
      assert.equal(response.status(), 200, url);
      assert.match(response.headers()["content-type"] ?? "", /^image\/png/);
      const image = await response.body();
      assert.equal(image.readUInt32BE(16), 1200, url);
      assert.equal(image.readUInt32BE(20), 630, url);
      await response.dispose();
    }
  }
  const paths = ["/", "/news", "/measures", "/projects", "/spenden"];
  const projectResponse: { articles?: unknown } = await (
    await crawler.request.get(`${base}/api/public/articles?limit=100`)
  ).json();
  const projects = ProjectListSchema.array().parse(projectResponse.articles);
  // Historic disposable fixture images can be deliberately malformed; prefer actual published content.
  const project = projects.find((item) => !item.slug.startsWith("automated-")) ?? projects[0];
  if (project) paths.push(`/projects/${project.slug}`);
  const newsResponse: { news?: unknown; events?: unknown } = await (
    await crawler.request.get(`${base}/api/public/news`)
  ).json();
  const news = NewsListSchema.array().parse(newsResponse.news)[0];
  if (news) paths.push(`/news/${news.slug}`);
  const eventsResponse: { events?: unknown } = await (
    await crawler.request.get(`${base}/api/public/events?limit=1`)
  ).json();
  const event = EventSchema.array().parse(eventsResponse.events)[0];
  if (event) paths.push(`/events/${event.slug}`);
  for (const path of paths) {
    const response = await visitPage(page, `${base}${path}?utm_source=telegram`, { waitUntil: "domcontentloaded" });
    assert.equal(response?.status(), 200, `${path}: public SSR`);
    const html = await response!.text();
    assert.ok(html.indexOf('property="og:title"') < 8192, `${path}: preview tags precede large styles/preloads`);
    const read = async (key: string) => {
      const tag = page.locator(`head meta[name="${key}"],head meta[property="${key}"]`);
      assert.equal(await tag.count(), 1, `${path}: one ${key}`);
      return await tag.getAttribute("content");
    };
    const description = await read("description");
    assert.ok(
      description && description.length > 0 && !description.includes(" Description") && !description.includes("seo."),
      `${path}: useful summary`,
    );
    assert.equal(await read("og:description"), description);
    assert.equal(await read("twitter:description"), description);
    assert.equal(await read("og:title"), await page.title());
    assert.equal(await read("twitter:title"), await page.title());
    const canonical = await page.locator('head link[rel="canonical"]').getAttribute("href");
    assert.ok(canonical && new URL(canonical).pathname === path && !new URL(canonical).search);
    assert.equal(await read("og:url"), canonical);
    const image = await read("og:image");
    assert.ok(image && /^https?:/.test(image));
    assert.equal(await read("twitter:card"), "summary_large_image");
    assert.equal(await read("twitter:image"), image);
    assert.equal(await read("og:image:width"), "1200");
    assert.equal(await read("og:image:height"), "630");
    const imageResponse = await crawler.request.get(image);
    assert.equal(imageResponse.status(), 200, `${path}: anonymous preview image`);
    assert.equal(imageResponse.headers()["content-type"], "image/png");
    const png = await imageResponse.body();
    assert.equal(png.readUInt32BE(16), 1200);
    assert.equal(png.readUInt32BE(20), 630);
    console.log(`PASS crawler SSR: ${path}`);
  }
  const preview = await visitPage(page, `${base}/?blokkliPreview=1&preview_token=seo-test-sentinel`, {
    waitUntil: "domcontentloaded",
  });
  assert.equal(preview?.status(), 200);
  assert.equal(await page.locator('meta[name="robots"]').getAttribute("content"), "noindex, nofollow, noarchive");
  assert.equal(await page.locator('head link[rel="canonical"],head meta[property="og:url"]').count(), 0);
  assert.ok(!(await page.locator("head").innerHTML()).includes("seo-test-sentinel"));

  const missing = await visitPage(page, `${base}/seo-missing-page-issue-123`, { waitUntil: "domcontentloaded" });
  assert.equal(missing?.status(), 404);
  assert.match((await page.locator('head meta[name="robots"]').getAttribute("content")) ?? "", /noindex/);
  const sitemap = await crawler.request.get(`${base}/sitemap.xml`);
  assert.equal(sitemap.status(), 200);
  assert.match(sitemap.headers()["content-type"] ?? "", /xml/);
  const sitemapText = await sitemap.text();
  const urls = [...sitemapText.matchAll(/<loc>([^<]+)<\/loc>/g)].map((entry) => new URL(entry[1]!));
  assert.ok(
    urls.length > 10 && urls.every((url) => !url.search && !url.hash && !url.pathname.startsWith("/elections/thesen")),
  );
  assert.equal(new Set(urls.map((url) => url.href)).size, urls.length);
  assert.equal(new Set(urls.map((url) => url.origin)).size, 1);
  assert.ok(urls.some((url) => url.pathname === "/ki"));
  assert.ok(urls.every((url) => url.pathname !== "/api/ai-register"));
  const sitemapOrigin = urls[0]!.origin;
  const layout = SiteLayoutSchema.parse(await (await crawler.request.get(`${base}/api/public/site-layout`)).json());
  for (const item of layout.pages) {
    if (item.slug && isPageSlug(item.slug)) {
      const path = pagePath(item.slug);
      assert.ok(
        urls.some((url) => url.pathname === path),
        path,
      );
    }
  }
  for (const redirect of ["/feedback", "/spenden-statt-schenken", "/wahlcheck"]) {
    assert.ok(!urls.some((url) => url.pathname === redirect), redirect);
  }
  const { measures: rawMeasures, catalogVersion: rawCatalog }: { measures: unknown; catalogVersion: unknown } = await (
    await crawler.request.get(`${base}/api/public/measures`)
  ).json();
  const measures = MeasureSchema.array().parse(rawMeasures);
  const catalog = CatalogSchema.parse(rawCatalog);
  // The endpoint has already projected Directus team IDs to { id } in its public response.
  const municipality = MunicipalitySchema.extend({ localteam_id: TeamIdentitySchema.pick({ id: true }).nullable() });
  const { scores } = StatisticsSchema.extend({
    municipalities: municipality.array(),
    scores: StatisticsSchema.shape.scores.element.extend({ municipality }).array(),
  }).parse(await (await crawler.request.get(`${base}/api/public/stats/${encodeURIComponent(catalog.name)}`)).json());
  const detailPaths = urls
    .map((url) => url.pathname)
    .filter((path) => /^\/(?:measures|municipalities)\//.test(path))
    .filter((path) => !["/measures/sectors", "/municipalities/updates"].includes(path));
  const expectedDetailPaths = new Set([
    ...measures.flatMap((measure) => {
      const slug = routeSlug(measure.slug);
      return slug && slug !== "sectors" ? [`/measures/${slug}`] : [];
    }),
    ...scores.flatMap((score) => {
      const slug = routeSlug(score.municipality?.slug);
      return slug && slug !== "updates" && score.published && Number(score.percentage_rated) >= 100
        ? [`/municipalities/${slug}`]
        : [];
    }),
  ]);
  assert.deepEqual(new Set(detailPaths), expectedDetailPaths, "Only public current catalogue detail URLs");
  const robots = await crawler.request.get(`${base}/robots.txt`);
  assert.equal(robots.status(), 200);
  assert.ok((await robots.text()).includes(`Sitemap: ${sitemapOrigin}/sitemap.xml`));
  for (const path of ["/api/ai-register", "/ki"]) {
    const profile = await visitPage(page, `${base}${path}`, { waitUntil: "domcontentloaded" });
    assert.equal(profile?.status(), 200, `${path}: anonymous profile`);
    assert.equal(await page.locator('head link[rel="canonical"]').getAttribute("href"), `${sitemapOrigin}/ki`);
    for (const selector of ['meta[property="og:image"]', 'meta[name="twitter:image"]']) {
      assert.equal(
        await page.locator(selector).getAttribute("content"),
        sitemapOrigin + staticImagePath("/ki", "de-DE"),
      );
    }
    assert.equal(await page.locator("h1").textContent(), "Kommunaler Klimaschutzcheck und Ranking");
    const sitemapLink = page.locator("#quellen").getByRole("link", { name: "Sitemap (XML)", exact: true });
    assert.equal(await sitemapLink.getAttribute("href"), `${sitemapOrigin}/sitemap.xml`);
  }
  assert.equal(await page.locator("#bewertungsmethodik").count(), 1);
  const examples = await page
    .locator('main a[href*="/municipalities/"], main a[href*="/measures/"]')
    .evaluateAll((links) => links.map((link) => new URL(link.getAttribute("href")!, document.baseURI).pathname));
  for (const example of examples) assert.ok(expectedDetailPaths.has(example), `Published example ${example}`);
  for (const section of ["/measures/", "/municipalities/"]) {
    if (detailPaths.some((path) => path.startsWith(section)))
      assert.ok(examples.some((path) => path.startsWith(section)));
  }
  for (const slug of ["presse", "ueber-uns"]) {
    if (!layout.pages.some((item) => item.slug === slug)) continue;
    const response = await visitPage(page, `${base}/${slug}`, { waitUntil: "domcontentloaded" });
    assert.equal(response?.status(), 200);
    assert.equal(await page.locator('article a[href="/ki"][hreflang="de"]').count(), 1);
  }
  console.log("PASS configured robots/sitemap and preview exclusions");

  const context = await browser.newContext({ locale: "de-DE", serviceWorkers: "block" });
  const interactive = await context.newPage();
  await visitPage(interactive, `${base}/`);
  await waitForHydration(interactive);
  const homepageLinks = await interactive.locator('a[href="/projects"]').count();
  // The minimal development CMS has no homepage navigation. The two
  // catalogue landing pages link to each other even on that installation.
  if (!homepageLinks) {
    await visitPage(interactive, `${base}/measures`);
    await waitForHydration(interactive);
  }
  for (const path of homepageLinks ? ["/projects", "/municipalities"] : ["/municipalities", "/measures"]) {
    await interactive.locator(`a[href="${path}"]`).first().click();
    await interactive.waitForURL(`${base}${path}`);
    await interactive.waitForFunction((expectedPath) => {
      const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute("href");
      return canonical && new URL(canonical).pathname === expectedPath;
    }, path);
    await interactive.waitForFunction(
      () => document.querySelector('meta[property="og:title"]')?.getAttribute("content") === document.title,
    );
    assert.equal(await interactive.locator('head meta[name="description"]').count(), 1);
    assert.equal(
      await interactive.locator('head meta[property="og:description"]').getAttribute("content"),
      await interactive.locator('head meta[name="description"]').getAttribute("content"),
    );
    assert.equal(
      new URL((await interactive.locator('head link[rel="canonical"]').getAttribute("href"))!).pathname,
      path,
    );
    console.log(`PASS hydrated navigation: ${path}`);
  }
  await context.close();
} finally {
  await crawler.close();
  await browser.close();
}
