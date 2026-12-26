/** Local production-build benchmark. Each sample starts with a fresh browser cache. */
import { PUBLIC_NUXT_ROUTES } from "../../../src/frontend/shared/publicRoutes.ts";
import { collectPublicPageErrors, launchBrowser, newContext, waitForHydration } from "./lib/browser.js";

const [base, ...details] = process.argv.slice(2);
const compare = process.env.SLK_PERF_COMPARE;
const origins = compare ? [base, compare] : [base];
if (origins.some((origin) => !origin || !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)))
  throw new Error("Provide a loopback origin including port, followed by optional public paths");
const paths = [...new Set([...PUBLIC_NUXT_ROUTES.map(({ url }) => url), ...details])];
if (details.some((path) => !/^\/[\w-]+(?:\/[\w-]+)*$/.test(path) || /^\/elections\/thesen\//i.test(path)))
  throw new Error("Use public paths only, without credentials, queries or fragments");
const rounds = Number(process.env.SLK_PERF_ROUNDS ?? 3);
if (!Number.isSafeInteger(rounds) || rounds < 1 || rounds > 10) throw new Error("Expected 1–10 rounds");
const mobile = process.env.SLK_PERF_MOBILE === "1";
const browser = await launchBrowser(true);
type Observation = { shift: number; longestTask: number };
declare global {
  interface Window {
    slkObservation: Observation;
  }
}
try {
  for (let round = 1; round <= rounds; round++) {
    for (const path of paths) {
      // Interleave builds so changing VM load affects both. Reverse order each round.
      for (const origin of round % 2 ? origins : [...origins].reverse()) {
        const context = await newContext(
          browser,
          mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : {},
        );
        const page = await context.newPage();
        const errors = collectPublicPageErrors(page);
        const failures = new Set<string>();
        page.on("response", (response) => {
          if (response.status() < 400) return;
          const url = new URL(response.url());
          // Retain status and endpoint group only, never queries, access tokens or CMS identifiers.
          const group = url.pathname.match(/^\/api\/(?:public\/)?[a-z-]+/i)?.[0] ?? response.request().resourceType();
          failures.add(`${response.status()} ${group}`);
        });
        const sample = { origin, path, round, mobile };
        let status: number | undefined;
        let stage = "navigation";
        try {
          if (mobile) {
            const session = await context.newCDPSession(page);
            await session.send("Emulation.setCPUThrottlingRate", { rate: 3 });
          }
          await page.addInitScript(() => {
            performance.setResourceTimingBufferSize(2000);
            const observation = (window.slkObservation = { shift: 0, longestTask: 0 });
            new PerformanceObserver((entries) => {
              for (const entry of entries.getEntries()) {
                if (entry.entryType === "longtask") {
                  observation.longestTask = Math.max(observation.longestTask, entry.duration);
                } else {
                  const shift = entry as PerformanceEntry & { hadRecentInput: boolean; value: number };
                  if (!shift.hadRecentInput) observation.shift += shift.value;
                }
              }
            }).observe({ entryTypes: ["layout-shift", "longtask"] });
            new PerformanceObserver((entries) => {
              for (const entry of entries.getEntries()) performance.mark("slk-lcp", { startTime: entry.startTime });
            }).observe({ type: "largest-contentful-paint", buffered: true });
          });
          const response = await page.goto(origin + path, { waitUntil: "commit", timeout: 30000 });
          status = response?.status();
          if (!response?.ok()) throw new Error("Navigation failed");
          stage = "hydration";
          await waitForHydration(page);
          stage = "measurement";
          const ready = await page.evaluate(() => Math.round(performance.now()));
          // Give paints and post-mount work a fixed observation window. Never wait for map tiles or analytics.
          await page.waitForTimeout(500);
          const metrics = await page.evaluate(() => {
            const [nav] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
            const resources = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
            const scripts = resources.filter((entry) => new URL(entry.name).pathname.endsWith(".js"));
            const styles = resources.filter((entry) => new URL(entry.name).pathname.endsWith(".css"));
            const fcp = performance.getEntriesByName("first-contentful-paint")[0];
            const lcp = performance.getEntriesByName("slk-lcp").at(-1);
            return {
              ttfb: Math.round(nav.responseStart),
              fcp: fcp ? Math.round(fcp.startTime) : null,
              lcp: lcp ? Math.round(lcp.startTime) : null,
              shift: Number(window.slkObservation.shift.toFixed(4)),
              longestTask: Math.round(window.slkObservation.longestTask),
              htmlBytes: nav.decodedBodySize,
              jsBytes: scripts.reduce((total, entry) => total + entry.decodedBodySize, 0),
              scripts: scripts.length,
              cssBytes: styles.reduce((total, entry) => total + entry.decodedBodySize, 0),
              catalogs: resources.filter((entry) => new URL(entry.name).pathname === "/api/public/catalogs").length,
              mainChars: document.querySelector<HTMLElement>("main")?.innerText.trim().length ?? 0,
            };
          });
          console.log(
            JSON.stringify({ ...sample, status, ready, ...metrics, errors: errors.length, failures: [...failures] }),
          );
          if (errors.length || !metrics.mainChars) process.exitCode = 1;
        } catch {
          console.log(
            JSON.stringify({ ...sample, failed: true, stage, status, errors: errors.length, failures: [...failures] }),
          );
          process.exitCode = 1;
        } finally {
          await context.close();
        }
      }
    }
  }
} finally {
  await browser.close();
}
