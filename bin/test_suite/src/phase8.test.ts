import { directoryArs } from "../../../src/frontend/shared/municipalityArs.js";
import { EventEmitter } from "node:events";
import * as stadtlandzahlAvailability from "../../../src/frontend/server/utils/stadtlandzahlAvailability.js";
import * as mapTileCache from "../../../src/frontend/server/utils/mapTileCache.js";
import * as stadtlandzahlResponseCache from "../../../src/frontend/server/utils/stadtlandzahlResponseCache.js";
import { loggingModule } from "./lib/loggingModules.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import ts from "typescript";
import { runInNewContext } from "node:vm";
import { checkTypeCoverage } from "../../../src/frontend/scripts/check-type-coverage.mjs";
import { directusErrorDetails, requestErrorStatus } from "../../../src/frontend/shared/requestError.js";
import {
  buildArticleDoc,
  buildBlockDoc,
  buildMemberDoc,
  buildMeasureDoc,
  extractBlockText,
} from "../../../src/frontend/server/utils/extractContent.js";

const root = new URL("../../../", import.meta.url);

test("coverage gate rejects unchecked JS, JavaScript Vue scripts and weakened compiler options", () => {
  const directory = mkdtempSync(join(tmpdir(), "slk-type-coverage-"));
  const options = {
    strict: true,
    allowJs: false,
    noUncheckedIndexedAccess: true,
    exactOptionalPropertyTypes: true,
    noImplicitReturns: true,
    noFallthroughCasesInSwitch: true,
  };
  try {
    mkdirSync(join(directory, ".nuxt"));
    mkdirSync(join(directory, "scripts"));
    for (const context of ["app", "server", "shared", "node"]) {
      writeFileSync(
        join(directory, ".nuxt", `tsconfig.${context}.json`),
        JSON.stringify({
          compilerOptions: options,
          vueCompilerOptions: { strictTemplates: true, checkUnknownEvents: true },
          include: ["../*.ts", "../*.vue"],
        }),
      );
    }
    writeFileSync(
      join(directory, "scripts/tsconfig.json"),
      JSON.stringify({ compilerOptions: options, include: ["../*.ts"] }),
    );
    writeFileSync(
      join(directory, "tsconfig.tooling.json"),
      JSON.stringify({ compilerOptions: { ...options, allowJs: true, checkJs: true }, include: ["tooling.js"] }),
    );
    writeFileSync(join(directory, "app.ts"), "export const ok = true;");
    writeFileSync(join(directory, "tooling.js"), "module.exports = {};");
    writeFileSync(join(directory, "app.vue"), '<script setup lang="ts">const ok = true;</script>');
    assert.equal(checkTypeCoverage(directory), 3);
    writeFileSync(join(directory, "unchecked.js"), "module.exports = {};");
    assert.throws(() => checkTypeCoverage(directory), /Unchecked sources:\nunchecked.js/);
    rmSync(join(directory, "unchecked.js"));
    writeFileSync(join(directory, "unchecked.jsx"), "export default <main />;");
    assert.throws(() => checkTypeCoverage(directory), /Unchecked sources:\nunchecked.jsx/);
    rmSync(join(directory, "unchecked.jsx"));
    writeFileSync(join(directory, "app.vue"), "<script setup>const ok = true;</script>");
    assert.throws(() => checkTypeCoverage(directory), /Unchecked Vue script/);
    writeFileSync(join(directory, "app.vue"), "<template><main /></template>");
    writeFileSync(
      join(directory, ".nuxt/tsconfig.server.json"),
      JSON.stringify({ compilerOptions: { ...options, exactOptionalPropertyTypes: false }, include: ["../*.ts"] }),
    );
    assert.throws(() => checkTypeCoverage(directory), /must enable exactOptionalPropertyTypes/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("release commands enforce the whole gate and expose translation sources read-only", () => {
  const pkg = JSON.parse(readFileSync(new URL("src/frontend/package.json", root), "utf8"));
  assert.equal(pkg.scripts.prebuild, "npm run typecheck");
  assert.equal(pkg.scripts.pregenerate, "npm run typecheck");
  const scripts = pkg.scripts as Record<string, string>;
  const required = new Set<string>();
  function collect(name: string) {
    assert.ok(scripts[name], `Missing npm script ${name}`);
    if (required.has(name)) return;
    required.add(name);
    for (const match of scripts[name].matchAll(/\bnpm run ([\w:-]+)/g)) collect(match[1]!);
  }
  collect("typecheck");
  for (const check of [
    "security:check",
    "translations:check",
    "logging:check",
    "typecheck:coverage",
    "lint:types",
    "typecheck:scripts",
    "typecheck:tooling",
  ])
    assert.ok(required.has(check), `The production type gate must run ${check}`);
  assert.match(scripts.typecheck!, /bash typecheck\.sh/);
  assert.match(pkg.scripts["lint:types"], /\*\*\/\*\.vue/);
  assert.equal(pkg.scripts["typecheck:baseline"], undefined);
  assert.match(
    readFileSync(new URL("podman-compose.yaml", root), "utf8"),
    /src\/directus\/translations:\/directus\/translations:ro/,
  );
  assert.match(readFileSync(new URL("src/frontend/nuxt.config.ts", root), "utf8"), /typeCheck: "build"/);
});

test("strict compiler settings reject optional undefined, unchecked indexing, missing returns and fallthrough", () => {
  const directory = mkdtempSync(join(tmpdir(), "slk-strict-probe-"));
  try {
    const file = join(directory, "probe.ts");
    writeFileSync(
      file,
      `export {}; const value: {label?: string} = {label: undefined};
const items: string[] = []; items[0].toUpperCase();
function incomplete(input: boolean) { if(input) return 1; }
function branch(input: number) {switch(input) {case 0: console.log(input); case 1: break;}}
`,
    );
    const program = ts.createProgram([file], {
      strict: true,
      exactOptionalPropertyTypes: true,
      noUncheckedIndexedAccess: true,
      noImplicitReturns: true,
      noFallthroughCasesInSwitch: true,
      noEmit: true,
      types: [],
      skipLibCheck: true,
    });
    const codes = new Set(ts.getPreEmitDiagnostics(program).map((diagnostic) => diagnostic.code));
    for (const code of [2375, 2532, 7030, 7029]) assert.ok(codes.has(code), `Missing strict diagnostic ${code}`);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("search document builders preserve valid content and refuse malformed external values", () => {
  assert.equal(
    buildArticleDoc({
      slug: "story",
      status: "published",
      title: "Story",
      abstract: "**Useful**",
      article_text: "Text",
    })?.url,
    "/projects/story",
  );
  assert.equal(
    buildBlockDoc(
      { uuid: "b", entity_uuid: "page-id", bundle: "heading", props: { text: "Title" } },
      "Page",
      "",
      "page-slug",
    )?.url,
    "/page-slug#block-b",
  );
  assert.equal(
    buildMeasureDoc({ slug: "solar", name: "Solar", description: "<p>Energy</p>", status: "published" }, "v2")?.text,
    "Energy",
  );
  assert.equal(buildMemberDoc({ id: "u", first_name: "Ada", show_on_team_page: true })?.title, "Ada");
  assert.equal(buildMemberDoc({ id: "u", first_name: "Ada", show_on_team_page: false }), null);
  for (const input of [null, [], { title: {} }, { status: "published", slug: 42 }])
    assert.equal(buildArticleDoc(input), null);
  assert.equal(buildBlockDoc({ uuid: "b", entity_uuid: "p", bundle: "heading", props: [] }, "Page"), null);
  assert.equal(extractBlockText("hero", { title: { private: true }, subtitle: "Valid" }), "Valid");
});

test("Directus error narrowing handles transport variants without trusting malformed exceptions", () => {
  for (const response of [
    { data: { errors: [{ extensions: { code: "RECORD_NOT_UNIQUE" }, message: "email exists" }] } },
    { response: { _data: { errors: [{ extensions: { code: "RECORD_NOT_UNIQUE" }, message: "email exists" }] } } },
  ]) {
    assert.equal(directusErrorDetails(response)[0]?.code, "RECORD_NOT_UNIQUE");
  }
  for (const input of [null, "error", { data: { errors: { private: true } } }])
    assert.deepEqual(directusErrorDetails(input), []);
  assert.equal(directusErrorDetails({ data: { errors: [null, { message: { private: true } }] } })[1]?.message, "");
  assert.equal(requestErrorStatus({ response: { status: 403 } }), 403);
});

test("StadtLandZahl proxy forwards Node request bytes while replacing credentials and rewriting responses", async (t) => {
  const source = readFileSync(new URL("src/frontend/server/api/stadtlandzahl/[...path].ts", root), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} as { default: (event: unknown) => Promise<Response> } };
  const requests: { url: string; init: RequestInit }[] = [];
  const limitKeys: string[] = [];
  let denyOverview = false;
  let alternate = false;
  let primaryStatus = 200;
  let secondaryStatus = 200;
  let cacheControl = "";
  let fixture: Response | undefined;
  const downstream = new EventEmitter();
  const privateValue = "private-fixture-must-never-be-logged";
  const requestId = "21cd9239-4051-49ad-9c89-87aa88642930";
  const warnings = t.mock.method(console, "warn", () => {});
  runInNewContext(compiled.outputText, {
    module,
    exports: module.exports,
    Headers,
    Response,
    AbortSignal,
    AbortController,
    performance,
    URL,
    Buffer,
    Uint8Array,
    require: (id: string) => {
      const logging = loggingModule(id);
      if (logging) return logging;
      if (id === "../../utils/stadtlandzahlAvailability") return stadtlandzahlAvailability;
      if (id === "../../utils/mapTileCache") return mapTileCache;
      if (id === "../../utils/stadtlandzahlResponseCache") return stadtlandzahlResponseCache;
      if (id.endsWith("/municipalityDirectory"))
        return { resolveMunicipality: async (ars: string) => ({ area: directoryArs(ars) }) };
      assert.equal(id, "../../utils/rateLimit");
      return {
        rateLimit: async (_event: unknown, key: string) => {
          limitKeys.push(key);
          return !denyOverview || key === "stadtlandzahl";
        },
      };
    },
    createError: (options: object) => Object.assign(new Error("Rejected proxy request"), options),
    defineEventHandler: (handler: unknown) => handler,
    getStadtlandzahlAuthorization: () => "Basic upstream-fixture",
    getStadtlandzahlBaseUrls: () => [
      new URL("https://upstream.example.org"),
      ...(alternate ? [new URL("https://backup.example.org")] : []),
    ],
    resolveStadtlandzahlUrl: (path: string, _query: unknown, base: URL) => new URL(path, base),
    rewriteStadtlandzahlUrl: (url: string) => url.replace("https://upstream.example.org", "/api/stadtlandzahl"),
    rewriteStadtlandzahlPayload: (value: unknown) => value,
    fetch: async (url: URL, init: RequestInit) => {
      requests.push({ url: String(url), init });
      if (url.pathname === "/api/collections/slow/") {
        downstream.emit("close");
        init.signal?.throwIfAborted();
      }
      if (fixture) return fixture;
      const status = url.hostname === "upstream.example.org" ? primaryStatus : secondaryStatus;
      if (status === 403 && url.searchParams.has("interrupted-denial")) {
        const body = new ReadableStream({
          start(controller) {
            controller.error(new Error("Fixture stream was interrupted"));
          },
        });
        return new Response(body, { status, headers: { "content-type": "application/json" } });
      }
      if (status !== 200) return new Response(null, { status });
      if (url.pathname === "/api/manifests/collections-index") {
        return Response.json({ collections: [] }, { headers: { "cache-control": cacheControl, etag: '"fixture"' } });
      }
      if (url.pathname.endsWith(".pbf"))
        return new Response(new Uint8Array([0, 255, 1]), {
          headers: { "content-type": "application/vnd.mapbox-vector-tile" },
        });
      return new Response(JSON.stringify({ results: [{ id: "ok" }] }), {
        headers: {
          "content-type": "application/json",
          "set-cookie": "private",
          location: "https://upstream.example.org/next",
        },
      });
    },
  });
  const response = await module.exports.default({
    method: "POST",
    path: "/api/stadtlandzahl/api/render/?format=json",
    node: {
      req: {
        headers: {
          authorization: "Bearer browser",
          cookie: "session=browser",
          host: "frontend.local",
          accept: "application/json",
          "x-request-id": ["a", "b"],
        },
        async *[Symbol.asyncIterator]() {
          yield Buffer.from('{"value":');
          yield Buffer.from("42}");
        },
      },
    },
  });
  assert.equal(requests[0]?.url, "https://upstream.example.org/api/render/?format=json");
  const headers = new Headers(requests[0]?.init.headers);
  assert.equal(headers.get("authorization"), "Basic upstream-fixture");
  assert.equal(headers.get("cookie"), null);
  assert.equal(headers.get("host"), null);
  assert.equal(headers.get("accept-encoding"), "gzip");
  assert.equal(Buffer.from(requests[0]?.init.body as Uint8Array).toString(), '{"value":42}');
  assert.equal(requests[0]?.init.redirect, "manual");
  assert.equal(response.headers.get("set-cookie"), null);
  assert.equal(response.headers.get("location"), "/api/stadtlandzahl/next");
  assert.deepEqual(await response.json(), { results: [{ id: "ok" }] });
  await module.exports.default({
    method: "GET",
    node: { req: { headers: {} } },
    path: "/api/stadtlandzahl/api/areas/051660016016/?format=json",
  });
  assert.equal(requests.at(-1)?.url, "https://upstream.example.org/api/areas/051660016000/?format=json");
  for (const [path, key] of [
    ["overview", "municipality-overview"],
    ["overview/regions/", "municipality-overview-regions"],
    ["overview/municipalities", "municipality-overview-members"],
    ["%6fverview/municipalities/?q=Berlin", "municipality-overview-search"],
  ]) {
    limitKeys.length = 0;
    await module.exports.default({
      method: "GET",
      node: { req: { headers: {} } },
      path: `/api/stadtlandzahl/api/collections/wind-turbines/${path}`,
    });
    assert.deepEqual(limitKeys, ["stadtlandzahl", key]);
  }
  limitKeys.length = 0;
  const tile = await module.exports.default({
    method: "GET",
    node: { req: { headers: {} } },
    path: "/api/stadtlandzahl/api/collections/wind-turbines/overview/tiles/3/4/2.pbf?snapshot=fixture",
  });
  assert.deepEqual(limitKeys, ["stadtlandzahl"]);
  assert.deepEqual([...new Uint8Array(await tile.arrayBuffer())], [0, 255, 1]);
  denyOverview = true;
  const beforeDenied = requests.length;
  await assert.rejects(
    module.exports.default({
      method: "GET",
      node: { req: { headers: {} } },
      path: "/api/stadtlandzahl/api/collections/wind-turbines/%6fverview",
    }),
    { statusCode: 429 },
  );
  assert.equal(requests.length, beforeDenied);

  const get = (query = "", method = "GET") =>
    module.exports.default({
      method,
      context: { securityLogRequestId: requestId },
      path: `/api/stadtlandzahl/api/manifests/collections-index${query}`,
      node: { req: { headers: {} } },
    });
  // The dashboard relies on browser HTTP caching and conditional upstream reads.
  cacheControl = "no-store";
  assert.equal((await get("?private")).headers.get("cache-control"), "no-store");
  await get("?private");
  assert.equal(new Headers(requests.at(-1)?.init.headers).has("if-none-match"), false);
  cacheControl = "public, max-age=60";
  const manifest = await get("?public");
  assert.equal(manifest.headers.get("etag"), '"fixture"');
  assert.equal(manifest.headers.get("cache-control"), cacheControl);
  primaryStatus = 304;
  assert.deepEqual(await (await get("?public")).json(), { collections: [] });
  assert.equal(new Headers(requests.at(-1)?.init.headers).get("if-none-match"), '"fixture"');
  primaryStatus = 404;
  assert.equal((await get("?public")).status, 404);
  primaryStatus = 200;
  await get("?public");
  assert.equal(new Headers(requests.at(-1)?.init.headers).has("if-none-match"), false);
  cacheControl = "";
  alternate = true;
  primaryStatus = 503;
  const beforeFailover = requests.length;
  assert.equal((await get()).status, 200);
  assert.deepEqual(
    requests.slice(beforeFailover).map(({ url }) => new URL(url).hostname),
    ["upstream.example.org", "backup.example.org"],
  );
  assert.ok(requests.slice(beforeFailover).every(({ init }) => init.signal));

  primaryStatus = 200;
  cacheControl = "public, immutable, max-age=60, stale-if-error=120";
  assert.equal((await get("?immutable")).status, 200);
  primaryStatus = 503;
  secondaryStatus = 504;
  const stale = await get("?immutable");
  assert.equal(stale.status, 200);
  assert.equal(stale.headers.get("cache-control"), "no-store");
  assert.deepEqual(await stale.json(), { collections: [] });

  secondaryStatus = 403;
  assert.equal((await get("?immutable")).status, 403);
  primaryStatus = 404;
  const beforeMissing = requests.length;
  assert.equal((await get("?immutable")).status, 404);
  assert.equal(requests.length, beforeMissing + 1);

  primaryStatus = 403;
  secondaryStatus = 200;
  const beforeDeniedStream = requests.length;
  assert.equal((await get("?interrupted-denial")).status, 403);
  assert.equal(requests.length, beforeDeniedStream + 1);

  primaryStatus = 200;
  cacheControl = "public, max-age=60, stale-if-error=120";
  assert.equal((await get("?mutable")).status, 200);
  primaryStatus = 503;
  secondaryStatus = 504;
  assert.equal((await get("?mutable")).status, 504);

  alternate = false;
  const reason = "verified_distribution_missing";
  for (const [status, type, body] of [
    [503, "application/json", JSON.stringify({ reason, stack: privateValue })],
    [503, "application/json", JSON.stringify({ reason: privateValue })],
    [503, "application/json", JSON.stringify({ reason, padding: "x".repeat(4096) })],
    [502, "text/html", "<html>" + privateValue],
    [500, "text/plain", privateValue],
    [429, "application/json", privateValue],
    [400, "text/html", privateValue],
    [401, "application/json", privateValue],
    [200, "application/json", "not-json " + privateValue],
  ] as const) {
    fixture = new Response(body, {
      status,
      statusText: privateValue,
      headers: {
        "content-type": type,
        "x-request-id": privateValue,
        location: privateValue,
        "x-internal": privateValue,
        "www-authenticate": privateValue,
        "cache-control": "public",
        "set-cookie": privateValue,
      },
    });
    const output = await get("?sensitive");
    assert.equal(output.status, status === 401 || status === 200 ? 502 : status);
    assert.equal(output.statusText, "");
    assert.equal(output.headers.get("cache-control"), "private, no-store");
    assert.equal(output.headers.get("x-request-id"), requestId);
    assert.ok(!JSON.stringify([...output.headers]).includes(privateValue));
    assert.deepEqual(await output.json(), {
      error: output.status >= 500 ? "SERVICE_UNAVAILABLE" : "REQUEST_REJECTED",
      requestId,
    });
  }
  const diagnostics = warnings.mock.calls.map((call) => String(call.arguments[0]));
  assert.ok(diagnostics.every((line) => !line.includes(privateValue)));
  assert.equal(diagnostics.filter((line) => line.includes(reason)).length, 1);
  assert.equal(JSON.parse(diagnostics.find((line) => line.includes(reason))!).requestId, requestId);
  fixture = new Response(null, { status: 503 });
  assert.equal((await get("", "HEAD")).body, null);
  fixture = new Response(privateValue, { status: 302, headers: { location: "https://private.example.org/" } });
  assert.equal((await get()).status, 502);
  fixture = new Response(privateValue, { status: 301, headers: { location: "/api/collections/" } });
  const moved = await get();
  assert.equal(moved.headers.get("location"), "/api/stadtlandzahl/api/collections/");
  assert.equal(moved.body, null);
  fixture = Response.json({ ok: true }, { headers: { "x-internal": privateValue, "x-request-id": privateValue } });
  assert.ok(!JSON.stringify([...(await get()).headers]).includes(privateValue));

  alternate = true;
  const before = requests.length;
  const previousWarnings = warnings.mock.callCount();
  const interrupted = await module.exports.default({
    method: "GET",
    path: "/api/stadtlandzahl/api/collections/slow/",
    node: { req: { headers: {} }, res: downstream },
  });
  assert.equal(interrupted.status, 499);
  assert.equal(requests.length, before + 1);
  assert.equal(requests.at(-1)?.init.signal?.aborted, true);
  assert.equal(warnings.mock.callCount(), previousWarnings);
  assert.equal(downstream.listenerCount("close"), 0);
  fixture = Response.json({ ok: true });
  const completed = await module.exports.default({
    method: "GET",
    path: "/api/stadtlandzahl/api/collections/normal/",
    node: { req: { headers: {} }, res: downstream },
  });
  assert.equal(completed.status, 200);
  assert.equal(downstream.listenerCount("close"), 0);
});

test("server tile reuse coalesces cold requests, isolates variants and bypasses conditional and ranged reads", async () => {
  const url = new URL("https://upstream.example/api/collections/wind-turbines/overview/tiles/6/33/21.pbf?snapshot=1");
  assert.ok(mapTileCache.isMapTile(url.pathname));
  assert.ok(mapTileCache.isMapTile("/api/collections/cycleway-infrastructure/maps/1234/tiles/10/22/23.pbf"));
  assert.equal(mapTileCache.isMapTile("/api/collections/solar/items/"), false);
  let calls = 0;
  const transport: typeof fetch = async (_url, init) => {
    assert.equal(new Headers(init?.headers).has("cookie"), false);
    return new Response(String(++calls), {
      headers: {
        "content-type": "application/vnd.mapbox-vector-tile",
        "cache-control": "public,max-age=3600",
        vary: "Accept,Cookie,origin",
      },
    });
  };
  const read = async (headers: Record<string, string> = {}, target = url) =>
    (await mapTileCache.fetchMapTile(target, { headers }, transport)).text();
  assert.deepEqual(await Promise.all([read(), read(), read({ cookie: "session=other" })]), ["1", "1", "1"]);
  assert.equal(await read(), "1");
  assert.equal(await read({ authorization: "Bearer other" }), "2");
  assert.equal(await read({ accept: "text/plain" }), "3");
  assert.equal(await read({}, new URL("?snapshot=2", url)), "4");
  assert.equal(await read({ range: "bytes=0-5" }), "5");
  assert.equal(await read({ "if-none-match": '"x"' }), "6");
  assert.equal(await read(), "1");
});

test("a shared tile waiter can time out before the owner finishes without starting another fetch", async () => {
  const url = new URL("https://tiles.example.org/shared-deadline");
  let finish!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  let calls = 0;
  const read = (signal?: AbortSignal) =>
    mapTileCache.fetchMapTile(url, signal ? { signal } : {}, async () => {
      calls++;
      return pending;
    });
  const owner = read();
  const controller = new AbortController();
  const waiter = read(controller.signal);
  const other = read();
  const timeout = new DOMException("Deadline expired", "TimeoutError");
  controller.abort(timeout);
  try {
    await assert.rejects(waiter, (reason: unknown) => reason === timeout);
  } finally {
    finish(
      new Response("map", {
        headers: {
          "content-type": "application/x-protobuf",
          "cache-control": "public, max-age=60",
        },
      }),
    );
  }
  assert.equal(await (await owner).text(), "map");
  assert.equal(await (await other).text(), "map");
  await assert.rejects(read(AbortSignal.abort()), { name: "AbortError" });
  assert.equal(calls, 1);
});

test("zero lifetime tiles require validation and are never served stale on upstream errors", async () => {
  const url = new URL("https://tiles.example.org/validate");
  let calls = 0;
  const transport: typeof fetch = async (_url, init) => {
    ++calls;
    const tag = new Headers(init?.headers).get("if-none-match");
    if (calls === 1) {
      assert.equal(tag, null);
      return new Response("bytes", {
        headers: {
          "content-type": "application/x-protobuf",
          "cache-control": "public, no-cache, max-age=0, must-revalidate",
          etag: 'W/"tile"',
        },
      });
    }
    assert.equal(tag, 'W/"tile"');
    return new Response(null, { status: calls === 2 ? 304 : 503 });
  };
  const read = () => mapTileCache.fetchMapTile(url, {}, transport);
  assert.equal(await (await read()).text(), "bytes");
  assert.equal(await (await read()).text(), "bytes");
  assert.equal((await read()).status, 503);
  assert.equal(calls, 3);
});

test("tile responses with unsupported sharing or invalid representations never enter the cache", async () => {
  const cases: Record<string, string>[] = [
    { "cache-control": "public, no-store" },
    { "cache-control": "private,max-age=3600" },
    { "set-cookie": "fixture=1" },
    { "content-type": "text/html" },
    { "content-range": "bytes 1-3/7" },
    { vary: "*" },
    { "content-length": "3000000" },
    { age: "100" },
  ];
  for (const [index, extra] of cases.entries()) {
    const url = new URL("https://tiles.example.org/dark/" + index);
    let count = 0;
    const transport: typeof fetch = async () =>
      new Response(String(++count), {
        headers: { "content-type": "image/png", "cache-control": "public, max-age=60", ...extra },
      });
    const read = async () => (await mapTileCache.fetchMapTile(url, {}, transport)).text();
    assert.equal(await read(), "1");
    assert.equal(await read(), "2");
  }
});
