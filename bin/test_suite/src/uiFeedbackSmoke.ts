import { visitPage } from "./lib/browserPacing.js";
import assert from "node:assert/strict";
import { launchBrowser, newContext, waitForHydration, collectPublicPageErrors } from "./lib/browser.js";
import { pointLatLng } from "../../../src/frontend/shared/tour.js";
import { MapResponseSchema } from "../../../src/frontend/shared/contracts/map.js";
import { waitFor } from "./lib/wait.js";
import { assertMunicipalityDetailLayout } from "./lib/municipalityDetail.js";
import { NewsListSchema } from "../../../src/frontend/shared/contracts/content.js";

const base = new URL(process.argv[2] ?? "http://localhost:8080").origin;
const map = MapResponseSchema.parse(await (await fetch(`${base}/api/public/map`)).json());
const feed = (await (await fetch(`${base}/api/public/news`)).json()) as { news: unknown };
const homepageNews = NewsListSchema.array().parse(feed.news).slice(0, 3);
assert(
  map.scores.some((score) => !score.published),
  "Seed an in-progress municipality for map acceptance",
);
assert(map.scores.every((score) => score.published || score.score_total === null));
const city = map.scores.find((score) => score.published)?.municipality;
assert(city, "Seed a complete published municipality for hero acceptance");
const browser = await launchBrowser(true);
try {
  const mapContext = await newContext(browser);
  try {
    const page = await mapContext.newPage();
    await visitPage(page, `${base}/map?v=${encodeURIComponent(map.catalogVersion.name)}`, {
      waitUntil: "domcontentloaded",
    });
    await waitForHydration(page);
    const markers = page.locator(".municipality-marker:visible");
    const located = map.scores.filter((score) => pointLatLng(score.municipality.geolocation));
    const total = () =>
      markers.evaluateAll((elements) =>
        elements.reduce(
          (sum, marker) => sum + Number(marker.querySelector(".municipality-count")?.textContent ?? 1),
          0,
        ),
      );
    await waitFor(
      "published map markers",
      async () => (await total()) === located.filter((score) => score.published).length,
    );
    await page.locator("input.toggle.toggle-sm").check();
    await waitFor("in-progress map markers", async () => (await total()) === located.length);
    // Follow an in-progress group until it resolves into a pin or a shared-location list.
    const unfinished = page.locator('.municipality-marker[aria-description*="Noch in Arbeit"]').first();
    const popup = page
      .locator(".municipality-popup .municipality-popup-item")
      .filter({ has: page.locator("a.canonical-button") })
      .first();
    await waitFor("in-progress popup", async () => {
      if (await popup.isVisible()) return true;
      await unfinished.press("Enter");
      return popup.isVisible();
    });
    const name = await popup.locator(".font-semibold").innerText();
    const join = popup.locator("a.canonical-button");
    const target = new URL(await join.evaluate((link: HTMLAnchorElement) => link.href));
    assert.equal(target.origin, base);
    assert.equal(target.pathname, "/register_localteam");
    assert.equal(target.searchParams.get("mode"), "join");
    assert.equal(target.searchParams.get("name"), name);
    assert(
      located.some(
        ({ published, municipality }) =>
          !published && municipality.name === name && municipality.ars === target.searchParams.get("ars"),
      ),
      "The join button must target the municipality in the popup",
    );
    console.log(
      `PASS map: ${located.length} located municipalities, including in-progress markers without private results`,
    );
  } finally {
    await mapContext.close();
  }
  for (const locale of ["de-DE", "en-GB", "it-IT"]) {
    for (const width of [390, 1440]) {
      for (const theme of ["light", "dark"] as const) {
        const context = await newContext(browser, { locale, viewport: { width, height: 1000 }, colorScheme: theme });
        try {
          const page = await context.newPage();
          const errors = collectPublicPageErrors(page);
          await visitPage(page, base, { waitUntil: "domcontentloaded" });
          await waitForHydration(page);
          assert.equal(await page.locator("h1").count(), 1);
          const steps = page.locator('[aria-labelledby="home-how"]');
          assert.equal(await steps.locator("a.canonical-button").count(), 3);
          assert.equal(await steps.locator("img.slk-home-step-icon").count(), 3);
          for (const icon of await steps.locator("img.slk-home-step-icon").all()) {
            await icon.evaluate((image) => (image as HTMLImageElement).decode());
          }
          assert.equal(await page.locator("html").getAttribute("lang"), locale);
          assert.equal(await page.locator('input[name="q"]').count(), 1);
          assert.equal(await page.locator('a.canonical-button[href="/municipalities"]').count(), 1);
          assert.equal(
            await page
              .locator("h1")
              .innerText()
              .then((text) => text.includes("home.title")),
            false,
          );
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
          await page.screenshot({ path: `/tmp/slk-home-${locale}-${width}-${theme}.png` });
          const newsSection = page.locator('[aria-labelledby="home-news"]');
          for (const item of homepageNews) {
            const card = newsSection.locator(`a[href="/news/${item.slug}"]`);
            assert.equal(await card.count(), 1);
            if (!item.image) {
              assert.equal(await card.locator("img").count(), 0);
              continue;
            }
            const image = card.locator("img");
            await image.scrollIntoViewIfNeeded();
            await waitFor("homepage news teaser image loads", () =>
              image.evaluate(
                (element) => element instanceof HTMLImageElement && element.complete && element.naturalWidth > 0,
              ),
            );
          }
          await visitPage(
            page,
            `${base}/municipalities/${city.slug}?v=${encodeURIComponent(map.catalogVersion.name)}`,
            {
              waitUntil: "domcontentloaded",
            },
          );
          await waitForHydration(page);
          await page.getByRole("heading", { level: 1, name: city.name, exact: true }).waitFor();
          await assertMunicipalityDetailLayout(page);
          const joinLink = page.locator('a.canonical-button[href^="/register_localteam?mode=join"]');
          const joinUrl = new URL(await joinLink.evaluate((link: HTMLAnchorElement) => link.href));
          assert.equal(joinUrl.searchParams.get("ars"), city.ars);
          assert.equal(joinUrl.searchParams.get("name"), city.name);
          const hero = page.locator("header").filter({ has: page.locator("h1") });
          assert.equal(await hero.locator("nav, a.canonical-button").count(), 0);
          const actions = page.getByTestId("municipality-sidebar-actions").filter({ visible: true });
          assert.equal(await actions.count(), 1);
          const historyLink = actions.locator('a[href*="/municipalities/updates"]');
          assert.equal(await historyLink.count(), 1);
          const historyUrl = new URL((await historyLink.getAttribute("href")) ?? "", base);
          assert.equal(historyUrl.searchParams.get("municipality"), city.slug);
          assert.equal(historyUrl.searchParams.get("v"), map.catalogVersion.name);
          assert.equal(await actions.locator('a[href="/data"], a[href^="/data/"]').count(), 1);
          assert.equal(await actions.locator('a[href^="/elections/"]').count(), 1);
          await page.screenshot({ path: `/tmp/slk-municipality-${locale}-${width}-${theme}.png`, fullPage: true });
          const group = page.locator('.canonical-toggle-group[data-padding="large"]:visible').first();
          await group.getByRole("radio").first().focus();
          await page.keyboard.press("End");
          await waitFor(
            "keyboard selects the municipality chart",
            async () => (await group.getByRole("radio").last().getAttribute("aria-checked")) === "true",
          );
          await page.keyboard.press("Home");
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
          await visitPage(page, `${base}/municipalities?v=${encodeURIComponent(map.catalogVersion.name)}`, {
            waitUntil: "domcontentloaded",
          });
          await waitForHydration(page);
          if (width < 420) {
            const filter = page.locator('.slk-filter-panel > button[aria-expanded="false"]');
            if (await filter.count()) await filter.click();
          }
          const icons = page.locator(".slk-city-filter-icon:visible");
          assert((await icons.count()) > 0);
          assert(
            await icons.evaluateAll((nodes) =>
              nodes.every((node) => {
                const style = getComputedStyle(node);
                return style.backgroundColor === style.color && style.maskImage !== "none";
              }),
            ),
          );
          assert.equal(errors.length, 0, errors.join("; "));
          console.log(
            `PASS ${locale} ${width}px ${theme}: homepage, municipality hero, keyboard toggles and city icons`,
          );
        } finally {
          await context.close();
        }
      }
    }
  }
  const tours = (await (await fetch(`${base}/api/public/tours?limit=1`)).json()) as { tours: { slug: string }[] };
  assert(tours.tours[0], "Seed a published project tour for retro toggle acceptance");
  for (const width of [390, 1440]) {
    for (const theme of ["light", "dark"] as const) {
      const context = await newContext(browser, { viewport: { width, height: 1000 }, colorScheme: theme });
      try {
        const page = await context.newPage();
        for (const path of ["/projects", "/measures", "/stats", `/projects/tours/${tours.tours[0].slug}`]) {
          await visitPage(page, `${base}${path}`, { waitUntil: "domcontentloaded" });
          await waitForHydration(page);
          if (width < 420 && path === "/measures") await page.locator(".slk-filter-panel > button").first().click();
          const group = page.locator(".canonical-toggle-group:visible").first();
          await group.waitFor();
          assert(
            await group.evaluate((element) => {
              const selected = element.querySelector('[aria-checked="true"]');
              if (!selected) return false;
              const probe = document.createElement("span");
              probe.style.backgroundColor = "var(--slk-filter-active-bg)";
              element.append(probe);
              const matches = getComputedStyle(probe).backgroundColor === getComputedStyle(selected).backgroundColor;
              probe.remove();
              return matches;
            }),
            `${path} must use its own palette in ${theme}`,
          );
          if (path.includes("/tours/")) {
            assert.equal(await group.getAttribute("data-appearance"), "retro");
            assert.equal(await group.evaluate((element) => getComputedStyle(element).borderRadius), "0px");
          }
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, path);
        }
        console.log(`PASS ${width}px ${theme}: project, measure, statistics palettes and retro tour toggle`);
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
}
