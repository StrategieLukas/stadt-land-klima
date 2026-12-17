import assert from "node:assert/strict";
import { test } from "node:test";
import type { BrowserContext, Route } from "playwright";
import { createBrowserPacing, guardPublicReads, isDeployedTarget } from "./lib/browserPacing.js";

const staging = "https://staging.stadt-land-klima.de";
const production = "https://www.stadt-land-klima.de";

test("only deployed origins use a single smoke worker and pacing", () => {
  for (const target of [staging, production, "https://stadt-land-klima.de", "https://directus.stadt-land-klima.de"]) {
    assert.equal(isDeployedTarget(target + "/backend"), true);
  }
  const pace = createBrowserPacing();
  for (const target of [
    "http://localhost:8080",
    "https://localhost:8443",
    "http://127.0.0.1:8180",
    "http://[::1]:8080",
    production + ":8443", // local Caddy with a host resolver override
    staging + ".example.org",
    "https://example.org/?origin=" + production,
  ]) {
    assert.equal(isDeployedTarget(target), false);
    assert.equal(pace.navigation(target), undefined);
    assert.equal(pace.read(target + "/api/public/news"), undefined);
  }
});

test("queued page starts stay spaced after slow timers and idle time costs no extra wait", async () => {
  let time = 0;
  const waits: number[] = [];
  const pace = createBrowserPacing(
    () => time,
    async (ms) => {
      waits.push(ms);
      time += ms + 500;
    },
  );
  await Promise.all([pace.navigation(staging), pace.navigation(staging), pace.navigation(staging)]);
  assert.deepEqual(waits, [4_000, 4_000]);
  time += 5_000;
  await pace.navigation(staging);
  assert.equal(waits.length, 2);
});

test("public API, CMS and asset reads have separate limits from navigation", async () => {
  let time = 0;
  const pace = createBrowserPacing(
    () => time,
    async (ms) => {
      time += ms;
    },
  );
  await pace.navigation(production);
  await pace.read(production + "/api/public/measures");
  await Promise.all(Array.from({ length: 5 }, () => pace.read(production + "/_nuxt/app.js")));
  assert.equal(time, 100);
  await pace.read(production + "/backend/assets/example");
  assert.equal(time, 125);
  await pace.navigation(production);
  assert.equal(time, 4_000);
});

test("read-only interception blocks writes immediately for both local and deployed tests", async () => {
  for (const origin of ["http://localhost:8080", staging, production]) {
    const calls: string[] = [];
    let blocked = 0;
    const context = {
      async route(_pattern: string, handler: (route: Route) => Promise<void>) {
        for (const method of ["GET", "HEAD", "POST", "PUT", "DELETE", "PATCH"]) {
          await handler({
            request: () => ({ method: () => method, isNavigationRequest: () => false, url: () => origin + "/asset" }),
            abort: () => calls.push("blocked " + method),
            continue: () => calls.push("sent " + method),
          } as unknown as Route);
        }
      },
    };
    await guardPublicReads(context as unknown as BrowserContext, origin, () => blocked++);
    assert.deepEqual(calls, [
      "sent GET",
      "sent HEAD",
      "blocked POST",
      "blocked PUT",
      "blocked DELETE",
      "blocked PATCH",
    ]);
    assert.equal(blocked, 4);
  }
});
