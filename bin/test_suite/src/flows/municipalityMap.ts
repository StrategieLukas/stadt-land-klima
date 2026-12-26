import { expect, type BrowserContext, type Page } from "@playwright/test";
import { collectPublicPageErrors, waitForHydration } from "../lib/browser.js";
import { visitPage } from "../lib/browserPacing.js";
import type { MapAssessment } from "../../../../src/frontend/shared/contracts/map.js";

/** Overlapping markers must remain selectable without altering the real CMS locations. */
export async function assertMunicipalityMap(
  context: BrowserContext,
  base: string,
  version: string,
  navigate: (page: Page, path: string) => Promise<void>,
) {
  const page = await context.newPage();
  const errors = collectPublicPageErrors(page);
  function town(slug: string, longitude: number, completed = true): MapAssessment {
    return {
      published: completed,
      score_total: completed ? 66.5 : null,
      percentage_rated: completed ? 100 : 13.51351,
      municipality: {
        name: slug,
        slug,
        municipality_type: slug === "west" ? "big_city" : "small_city",
        ars: slug === "work" ? "051660016000" : null,
        geolocation: { type: "Point", coordinates: [longitude, 51.16] },
      },
    };
  }
  const scores = [town("east", 10.55), town("west", 10.35), town("work", 10.55, false), town("other", 10.55, false)];
  try {
    await page.route("**/api/public/map?*", (route) =>
      route.fulfill({ json: { catalogVersion: { name: version, id: version }, scores } }),
    );
    await visitPage(page, base + "/tools", { waitUntil: "domcontentloaded" });
    await waitForHydration(page);
    await page.evaluate(() => {
      (window as unknown as Record<string, unknown>).publicNavigationMarker = true;
    });
    const map = page.locator(".municipality-map");
    const markers = map.locator(".municipality-marker");
    const group = map.getByRole("button", { name: /2 Kommunen.*vergrößern/ });
    const popup = map.locator(".municipality-popup");
    const toggle = page.getByRole("checkbox", { name: /Kommunen anzeigen/ });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await navigate(page, `/map?v=${version}`);
    await expect(markers).toHaveCount(1);
    await expect(group).toHaveText("2");
    await toggle.check();
    const expanded = map.getByRole("button", { name: /4 Kommunen.*vergrößern/ });
    await expect(expanded).toHaveText("4");
    await expanded.focus();
    await page.keyboard.press("Enter");
    const samePoint = map.getByRole("button", { name: /3 Kommunen.*Liste/ });
    await expect(samePoint).toBeFocused();
    await expect(samePoint).toHaveCSS("outline-style", "solid");
    await expect(markers).toHaveCount(2);
    await page.keyboard.press("Space");
    const rating = popup.locator("a.municipality-rating-link");
    await expect(rating).toBeFocused();
    await expect(rating).toHaveAttribute("href", `/municipalities/east?v=${version}`);
    const entries = popup.locator(".municipality-popup-item");
    await expect(entries).toHaveCount(3);
    // Two quick taps on successive groups can also produce a double-click.
    await samePoint.dispatchEvent("dblclick", { detail: 2 });
    await expect
      .poll(
        async () => {
          const frame = await map.boundingBox();
          const controls = await map.locator(".leaflet-control-zoom").boundingBox();
          const panel = await popup.boundingBox();
          return (
            !!frame &&
            !!controls &&
            !!panel &&
            panel.x >= frame.x &&
            panel.x + panel.width <= frame.x + frame.width &&
            panel.y >= controls.y + controls.height &&
            panel.y + panel.height <= frame.y + frame.height
          );
        },
        { message: "Municipality popup must fit the map below the zoom controls" },
      )
      .toBe(true);
    await expect(entries.nth(1)).toContainText("13,5%");
    await expect(entries.nth(1).locator("a")).toHaveAttribute("href", "/register_localteam?mode=join&name=other");
    await expect(entries.nth(2).locator("a")).toHaveAttribute(
      "href",
      "/register_localteam?mode=join&ars=051660016000&name=work",
    );
    await page.keyboard.press("Escape");
    await expect(samePoint).toBeFocused();
    await toggle.uncheck();
    await expect(map.getByRole("button", { name: "east", exact: true })).toBeVisible();
    await expect(map.locator(".municipality-count")).toHaveCount(0);

    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
    await navigate(page, `/municipalities?v=${version}&view=map`);
    await expect(group).toHaveText("2");
    await page.getByRole("button", { name: "Großstädte", exact: true }).click();
    await expect(map.getByRole("button", { name: "west", exact: true })).toBeVisible();
    await expect(markers).toHaveCount(1);
    await page.getByRole("button", { name: "Alle Kommunen", exact: true }).click();
    await group.click();
    await expect(markers).toHaveCount(2);
    await map.getByRole("button", { name: "west", exact: true }).click();
    await expect(rating).toHaveAttribute("href", `/municipalities/west?v=${version}`);
    expect(errors).toEqual([]);
  } finally {
    await page.close();
  }
}
