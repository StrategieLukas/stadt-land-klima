import type { BrowserContext, Page } from "playwright";
import { sleep } from "./wait.js";

const deployedHosts = new Set([
  "staging.stadt-land-klima.de",
  "www.stadt-land-klima.de",
  "stadt-land-klima.de",
  "directus.stadt-land-klima.de",
  "future.stadt-land-klima.de",
]);

/** Use the actual destination, including for direct npm invocations and local CLI overrides. */
export function isDeployedTarget(target: string): boolean {
  const url = URL.parse(target);
  return !!url && ["https:", "http:"].includes(url.protocol) && !url.port && deployedHosts.has(url.hostname);
}

/** Space request starts while allowing responses to finish in parallel. */
export function createBrowserPacing(now = () => performance.now(), pause = sleep) {
  function spacing(interval: number) {
    let next = 0;
    let tail = Promise.resolve();
    return () => {
      tail = tail.then(async () => {
        const remaining = next - now();
        if (remaining > 0) await pause(Math.ceil(remaining));
        next = now() + interval;
      });
      return tail;
    };
  }
  const pageStart = spacing(4_000);
  const api = spacing(125);
  const asset = spacing(25);
  return {
    navigation(url: string) {
      if (isDeployedTarget(url)) return pageStart();
    },
    read(url: string) {
      if (!isDeployedTarget(url)) return;
      return /^\/(?:api|backend)(?:\/|$)/.test(new URL(url).pathname) ? api() : asset();
    },
  };
}

// A single schedule spans all tabs, viewports and themes in this test process.
const pacing = createBrowserPacing();
export const waitForPageStart = pacing.navigation;

export async function visitPage(page: Page, url: string, options?: Parameters<Page["goto"]>[1]) {
  const slot = waitForPageStart(url);
  if (slot) await slot;
  return page.goto(url, options);
}

export async function reloadPage(page: Page, options?: Parameters<Page["reload"]>[0]) {
  const slot = waitForPageStart(page.url());
  if (slot) await slot;
  return page.reload(options);
}

/** Reuse the read-only suites' interception. Installing new routes in other suites would disable HTTP caching. */
export async function guardPublicReads(context: BrowserContext, origin: string, blocked?: () => void) {
  const deployed = isDeployedTarget(origin);
  await context.route("**/*", async (route) => {
    const request = route.request();
    if (!["GET", "HEAD"].includes(request.method())) {
      blocked?.();
      await route.abort();
      return;
    }
    if (deployed && !request.isNavigationRequest()) {
      const slot = pacing.read(request.url());
      if (slot) await slot;
    }
    await route.continue();
  });
}
