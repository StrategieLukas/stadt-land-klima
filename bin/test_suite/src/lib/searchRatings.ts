import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { expect } from "@playwright/test";
import { parse as parseYaml } from "yaml";
import { TranslationEntrySchema, type Locale } from "../../../../src/frontend/shared/i18n.js";
import type { TranslationKey } from "../../../../src/frontend/shared/translationKeys.js";
import type { Browser, Page } from "playwright";
import { collectPublicPageErrors, newContext, waitForHydration } from "./browser.js";
import { guardPublicReads, visitPage } from "./browserPacing.js";

const current = { id: "current", name: "v2.0", isCurrentFrontend: true };
const previous = { id: "previous", name: "v1.0", isCurrentFrontend: false };
const city = { ars: "110000000000", name: "Teststadt", prefix: "Land", level: 2, isReasonableForMunicipalRating: true };
const older = { ars: "051130000000", name: "Älterer Katalog", slug: "older" };
const team = {
  ars: "051110000000",
  name: "Mühlen & Höfe",
  prefix: "Stadt",
  level: 5,
  isReasonableForMunicipalRating: true,
};
const unclaimed = { ...team, ars: "051120000000", name: "Neustadt an der Küste & Umgebung" };
const region = {
  ars: "050000000000",
  name: "Testregion",
  prefix: "Land",
  level: 2,
  isReasonableForMunicipalRating: false,
};
const district = { ...region, ars: "051230001000", name: "Testbezirk", prefix: "Amt", level: 4 };

function translation(locale: Locale, key: TranslationKey) {
  const file = new URL(`../../../../src/directus/translations/${locale}/${key}.${locale}.yaml`, import.meta.url);
  return TranslationEntrySchema.parse(parseYaml(readFileSync(file, "utf8"))).value;
}

async function mockSearch(page: Page, teamLookup: Promise<void>) {
  const score = (catalog_version: typeof current, score_total: number, published = true, percentage_rated = 100) => ({
    catalog_version,
    score_total,
    published,
    percentage_rated,
  });
  const municipalities = [
    { ...city, id: "city", slug: "city", localteam_id: "one", scores: [score(previous, 33), score(current, 71.8)] },
    // This result only comes from the CMS. Even stale provider data must not replace its published rating.
    {
      ...older,
      id: "older",
      localteam_id: "two",
      scores: [score(current, 91, false), score(current, 92, true, 99), score(previous, 38)],
    },
  ];
  await page.route("**/api/public/catalogs", (route) => route.fulfill({ json: [previous, current] }));
  await page.route("**/api/public/sectors", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/content-search?*", (route) => route.fulfill({ json: { hits: [] } }));
  await page.route("**/api/public/municipalities?*", (route) => route.fulfill({ json: { municipalities } }));
  await page.route("**/api/area-search?*", (route) =>
    route.fulfill({ json: [city, team, unclaimed, region, district] }),
  );
  await page.route("**/api/public/area-municipalities?*", async (route) => {
    await teamLookup;
    await route.fulfill({ json: { municipalities: [], teamAreas: [team.ars] } });
  });
  await page.route(`**/api/areas/${unclaimed.ars}/?*`, (route) => route.fulfill({ json: unclaimed }));
  await page.route("**/api/register-check?*", (route) =>
    route.fulfill({
      json: { hasTeam: false, slug: null, percentageRated: null, published: false },
    }),
  );
}

export async function assertSearchRatingActions(browser: Browser, origin: string) {
  for (const [locale, width, colorScheme] of [
    ["de-DE", 1440, "light"],
    ["en-GB", 390, "dark"],
    ["en-GB", 768, "light"],
    ["it-IT", 1440, "dark"],
    ["de-DE", 360, "light"],
  ] as const) {
    const context = await newContext(browser, {
      locale,
      colorScheme,
      viewport: { width, height: 900 },
      reducedMotion: "reduce",
    });
    let releaseTeamLookup!: () => void;
    const teamLookup = new Promise<void>((resolve) => {
      releaseTeamLookup = resolve;
    });
    try {
      await guardPublicReads(context, origin);
      const page = await context.newPage();
      const errors = collectPublicPageErrors(page);
      await mockSearch(page, teamLookup);
      const response = await visitPage(page, `${origin}/news`, { waitUntil: "domcontentloaded" });
      assert(response?.ok(), `${locale}: news page must load`);
      await waitForHydration(page);
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(page.locator("html")).toHaveCSS("color-scheme", colorScheme);
      const t = (key: TranslationKey) => translation(locale, key);
      const panel = page.locator("#search-palette-panel");
      const embedded = width >= 640;
      const input = !embedded ? panel.locator("input") : page.locator("[data-search-header] input");
      const results = panel.locator(".palette-result");
      const row = (area: { name: string }) => results.filter({ hasText: area.name });
      const search = async () => {
        await page.keyboard.press("Control+k");
        await expect(input).toBeFocused();
        await expect(input).toHaveValue("");
        await input.fill("Test");
        await expect(results).toHaveCount(6);
      };

      const [lookup] = await Promise.all([
        page.waitForRequest((request) => new URL(request.url()).pathname === "/api/public/area-municipalities"),
        search(),
      ]);
      const requested = new URL(lookup.url()).searchParams.get("ars")?.split(",");
      assert.deepEqual(
        new Set(requested),
        new Set([team.ars, unclaimed.ars]),
        "Only unresolved rateable areas need team lookup",
      );
      // Lookups for unknown teams are pending. Known scores must already be usable.
      await expect(row(city).locator(".area-result-kind")).toHaveText(t("search.area_type.municipality"));
      await expect(row(city).locator(".slk-rating-chip")).toHaveText("72%");
      await expect(row(city).getByRole("link")).toHaveAttribute("href", "/municipalities/city");
      await expect(row(city).getByRole("button")).toHaveCount(0);
      await expect(row(older)).toContainText(`38% (${t("search.rating.old")})`);
      await expect(row(older).getByRole("link")).toHaveAttribute("href", "/municipalities/older?v=v1.0");
      await expect(panel).not.toContainText(/(?:91|92|99)%/);
      for (const area of [team, unclaimed]) {
        await expect(row(area).getByRole("link")).toHaveAttribute("href", `/municipalities/${area.ars}`);
        await expect(row(area).getByRole("button")).toHaveCount(0);
      }
      releaseTeamLookup();
      await expect(row(team)).toContainText(t("rating.no_published_score"));
      await expect(row(team).getByRole("button")).toHaveText(t("localteam.contact_action"));
      await expect(row(unclaimed).getByRole("button")).toHaveText(t("search.rating.start"));
      await expect(row(region).locator(".area-result-kind")).toHaveText(t("search.area_type.region"));
      await expect(row(region).getByRole("link")).toHaveAttribute("href", `/regions/${region.ars}`);
      await expect(row(district).locator(".area-result-kind")).toHaveText(t("search.area_type.not_rateable"));
      await expect(row(district).getByRole("link")).toHaveAttribute("href", `/data/${district.ars}`);
      await expect(results.getByRole("button")).toHaveCount(3);
      assert(
        await results.evaluateAll((rows) => rows.every((item) => item.scrollWidth <= item.clientWidth)),
        `${locale} at ${width}px: long names and actions fit inside the results`,
      );

      // Start from the input. Calling press on a button would focus it and hide a broken Tab path.
      const focusAction = async (area: { name: string }) => {
        await expect(input).toBeFocused();
        const target = row(area);
        await expect(target.getByRole("button")).toBeVisible();
        const index = Number(await target.getAttribute("data-search-result-index"));
        assert(Number.isInteger(index) && index >= 0 && index < 6);
        for (let i = 0; i <= index; i++) await page.keyboard.press("ArrowDown");
        await expect(target).toHaveClass(/palette-result--focused/);
        await page.keyboard.press("Tab");
        await expect(target.getByRole("button")).toBeFocused();
      };
      if (embedded) {
        const clear = page.locator("[data-search-header] button");
        await page.keyboard.press("Tab");
        await expect(clear).toBeFocused();
        await page.keyboard.press("Shift+Tab");
        await focusAction(older);
        await page.keyboard.press("Shift+Tab");
        await expect(input).toBeFocused();
        await expect(panel).toBeVisible();
        await input.dispatchEvent("keydown", { key: "Tab", isComposing: true });
        await expect(input).toBeFocused();
        await page.keyboard.press("ArrowDown");
        await expect(row(city)).toHaveClass(/palette-result--focused/);
        await page.keyboard.press("Tab"); // This published rating has no secondary action.
        await expect(clear).toBeFocused();
        await page.keyboard.press("Shift+Tab");
        await page.keyboard.press("ArrowUp");
        await page.keyboard.press("Tab");
        await expect(row(older).getByRole("button")).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(panel).toBeHidden();
        await expect(input).toBeFocused();
        await expect(input).toHaveValue("Test");
        await page.keyboard.press("Control+k");
        await expect(results).toHaveCount(6);
      }

      // A remount would initialize the draft again and conceal a broken route watcher.
      const title = page.locator("#feedback-title");
      for (const [intent, area] of [
        ["update", older],
        ["contact", team],
      ] as const) {
        const originalTitle = intent === "contact" ? await title.elementHandle() : null;
        if (intent === "contact") await search();
        const action = row(area).getByRole("button", {
          name: t(intent === "update" ? "search.rating.update" : "localteam.contact_action"),
          exact: true,
        });
        if (embedded) {
          await focusAction(area);
          await expect(action).toBeFocused();
          await page.keyboard.press("Enter");
        } else if (intent === "update") {
          await page.keyboard.press("Tab"); // Standalone close control, then the native link and action.
          await page.keyboard.press("Tab");
          await expect(row(older).getByRole("link")).toBeFocused();
          await page.keyboard.press("Tab");
          await expect(action).toBeFocused();
          await page.keyboard.press("Enter");
        } else await action.click();
        await expect(panel).toBeHidden();
        await expect(page).toHaveURL(
          (url) =>
            url.origin === origin &&
            url.pathname === "/contact" &&
            url.searchParams.get("type") === "localteam" &&
            url.searchParams.get("intent") === intent &&
            url.searchParams.get("municipality") === area.name,
        );
        await expect(page.locator("#feedback-type")).toHaveValue("localteam");
        const prefix = intent === "update" ? "search.rating.update_contact" : "localteam.contact";
        await expect(title).toHaveValue(t(`${prefix}_title`).replace(":name", area.name));
        if (originalTitle) {
          assert(await originalTitle.evaluate((input) => input.isConnected), "Reuse the mounted contact form");
        }
        await expect
          .poll(async () => (await page.locator("#feedback-content").inputValue()).trim())
          .toBe(t(`${prefix}_content`).replace(":name", area.name).trim());
        await expect(page.locator("#feedback-onboarding-hint")).toHaveCount(0);
      }
      await search();
      const start = row(unclaimed).getByRole("button", { name: t("search.rating.start") });
      if (embedded) {
        await focusAction(unclaimed);
        await expect(start).toBeFocused();
      }
      const [registration] = await Promise.all([
        page.waitForRequest((request) => new URL(request.url()).pathname === "/api/register-check"),
        embedded ? page.keyboard.press("Space") : start.click(),
      ]);
      assert.equal(new URL(registration.url()).searchParams.get("ars"), unclaimed.ars);
      await expect(panel).toBeHidden();
      await expect(page).toHaveURL(
        (url) =>
          url.origin === origin &&
          url.pathname === "/register_localteam" &&
          url.searchParams.get("ars") === unclaimed.ars &&
          url.searchParams.get("name") === unclaimed.name,
      );
      await expect(page.locator("main strong").filter({ hasText: unclaimed.name })).toBeVisible();
      await expect(page.getByRole("button", { name: t("localteam.create"), exact: true })).toBeVisible();
      assert.deepEqual(errors, [], `${locale} at ${width}px: no browser or public API errors`);
    } finally {
      releaseTeamLookup();
      await context.close();
    }
  }
}
