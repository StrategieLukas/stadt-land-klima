import { guardPublicReads, isDeployedTarget, visitPage } from "./browserPacing.js";
import assert from "node:assert/strict";
import type { Browser, Page } from "playwright";
import { newContext, waitForHydration } from "./browser.js";

/** Check usable document geometry, excluding the browser's reserved scrollbar strip. */
export async function assertPageGutter(page: Page, headingMaxWidth?: number): Promise<void> {
  const width = page.viewportSize()!.width;
  const label = `${new URL(page.url()).pathname} at ${width}px`;
  if (headingMaxWidth !== undefined) {
    try {
      await page.locator(".slk-page-main h1:visible").first().waitFor();
    } catch (cause) {
      throw new Error(`${label}: expected a visible main heading`, { cause });
    }
  }
  const gutter = width < 640 ? 16 : width < 768 ? 24 : 32;
  const geometry = await page.locator(".slk-page-main").evaluate((main) => {
    const shell = main.querySelector<HTMLElement>(":scope > [data-content-width]")!;
    const bounds = main.getBoundingClientRect();
    const content = shell.getBoundingClientRect();
    const style = getComputedStyle(main);
    const heading = Array.from(shell.querySelectorAll("h1")).find((node) => node.getClientRects().length);
    const cms = shell.querySelector(".cms-page-shell");
    return {
      x: bounds.x,
      width: bounds.width,
      left: content.left,
      right: content.right,
      contentWidth: content.width,
      full: shell.dataset.contentWidth === "full",
      padding: [parseFloat(style.paddingLeft), parseFloat(style.paddingRight)],
      headingLeft: heading?.getBoundingClientRect().left,
      cmsPadding: cms ? [getComputedStyle(cms).paddingLeft, getComputedStyle(cms).paddingRight] : null,
      overflow: document.documentElement.scrollWidth > innerWidth,
    };
  });
  const contentWidth = Math.min(geometry.width - 2 * gutter, geometry.full ? Infinity : 1280);
  const left = geometry.x + (geometry.width - contentWidth) / 2;
  assert.deepEqual(geometry.padding, [gutter, gutter], `${label}: one responsive gutter`);
  assert(Math.abs(geometry.left - left) <= 1, `${label}: centered content left edge`);
  assert(Math.abs(geometry.contentWidth - contentWidth) <= 1, `${label}: fluid content and width cap`);
  assert(
    Math.abs(geometry.right - (geometry.x + geometry.width - (left - geometry.x))) <= 1,
    `${label}: symmetric margins`,
  );
  assert.equal(geometry.overflow, false, `${label}: no document overflow`);
  if (headingMaxWidth !== undefined) {
    const headingLeft = geometry.x + (geometry.width - Math.min(headingMaxWidth, geometry.width - 2 * gutter)) / 2;
    assert(geometry.headingLeft !== undefined, `${label}: exercise a real heading`);
    assert(Math.abs(geometry.headingLeft - headingLeft) <= 1, `${label}: heading follows its content grid`);
  }
  if (geometry.cmsPadding) assert.deepEqual(geometry.cmsPadding, ["0px", "0px"], `${label}: no second CMS gutter`);
}

/** Shared by the read-only style gate and both development workflow profiles. */
export async function assertResponsivePageLayouts(
  browser: Browser,
  origin: string,
  details: readonly { path: string; headingMaxWidth?: number }[] = [],
  { parallelThemes = false, homepageHasHeading = true } = {},
): Promise<void> {
  const standard = [
    "/jobs",
    "/organisation",
    "/municipalities",
    "/news",
    "/events",
    "/projects",
    "/tools",
    "/measures",
    "/stats",
    "/contact",
    "/elections/wahlcheck",
    "/data",
  ];
  async function checkTheme(theme: "light" | "dark") {
    const context = await newContext(browser, { viewport: { width: 960, height: 1000 }, colorScheme: theme });
    await context.addInitScript((mode) => localStorage.setItem("slk_theme_preference", mode), theme);
    // Public layout verification must never submit forms or write CMS content.
    await guardPublicReads(context, origin);
    try {
      const check = async (page: Page, headingMaxWidth?: number) => {
        await assertPageGutter(page, headingMaxWidth);
        if (new URL(page.url()).pathname === "/data") {
          const visuals = page.locator(".data-dashboard-visuals");
          if (await visuals.count()) {
            const aligned = await visuals.evaluate((element) => {
              const shell = element.closest("[data-content-width]")!.getBoundingClientRect();
              // Below lg the wrapper uses display:contents; each panel occupies the shared grid.
              const panels: Element[] =
                getComputedStyle(element).display === "contents"
                  ? Array.from(element.querySelectorAll(".data-dashboard-panel"))
                  : [element];
              return Array.from(panels).every((panel) => {
                const bounds = panel.getBoundingClientRect();
                return Math.abs(bounds.left - shell.left) <= 1 && Math.abs(bounds.right - shell.right) <= 1;
              });
            });
            assert(aligned, "Dashboard visuals retain the shared outer gutter without additional margins");
          }
        }
      };
      // Each route is an independent layout sample. Keep late work from the
      // previous document from interrupting the next navigation.
      const visit = async (path: string, headingMaxWidth?: number, resize = false) => {
        const page = await context.newPage();
        const response = await visitPage(page, new URL(path, origin).href, { waitUntil: "domcontentloaded" });
        assert.equal(response?.status(), 200, `${path}: public page loads`);
        await waitForHydration(page);
        // Stats fetches its data on mount. Measure the loaded panel, not its skeleton.
        if (path === "/stats") await page.locator("#massnahmenstatistiken .canonical-toggle-group").first().waitFor();
        await check(page, headingMaxWidth);
        if (resize)
          for (const width of [390, 639, 640, 767, 768, 1024, 1440]) {
            await page.setViewportSize({ width, height: 1000 });
            await page.evaluate(
              () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
            );
            await check(page, headingMaxWidth);
          }
        await page.close();
      };
      await visit("/", homepageHasHeading ? 1280 : undefined);
      for (const path of standard) await visit(path, 1280);
      for (const path of ["/register_localteam", "/projects/submit"]) await visit(path, 768);
      await visit("/municipalities/updates", 896);
      for (const detail of details) await visit(detail.path, detail.headingMaxWidth);
      console.info(`[PASS] Page layout: 960px ${theme}, standard pages and narrow content`);
      for (const path of ["/jobs", "/news", "/data"]) {
        await visit(path, 1280, true);
        console.info(`[PASS] Page layout: ${path} ${theme}, phone/tablet/desktop and gutter boundaries`);
      }
    } finally {
      await context.close();
    }
  }
  if (parallelThemes && !isDeployedTarget(origin)) {
    const results = await Promise.allSettled([checkTheme("light"), checkTheme("dark")]);
    for (const result of results) {
      if (result.status === "rejected") throw result.reason;
    }
  } else {
    await checkTheme("light");
    await checkTheme("dark");
  }
}
