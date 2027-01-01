import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { GeoFeatureSchema } from "../../../src/frontend/shared/contracts/geometry.js";
import type { CollectionItems } from "../../../src/frontend/utils/collectionItems.js";
import { withNativeScaleZoom } from "../../../src/frontend/utils/chartZoom.js";
import { visualizationUrl } from "../../../src/frontend/shared/visualizationSafety.js";
import { fileURLToPath } from "node:url";

const frontend = createRequire(new URL("../../../src/frontend/package.json", import.meta.url));
type Fetcher = (input: URL, options: RequestInit) => Promise<Response>;
function load(fetcher: Fetcher, abortSignals: Pick<typeof AbortSignal, "timeout" | "any"> = AbortSignal) {
  const source = readFileSync(new URL("../../../src/frontend/utils/collectionItems.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  runInNewContext(compiled.outputText, {
    module,
    exports: module.exports,
    URL,
    AbortSignal: abortSignals,
    fetch: fetcher,
    window: { location: { origin: "https://site.test" } },
    require: (id: string) => {
      if (id === "zod") return frontend("zod");
      if (id === "~/shared/contracts/geometry") return { GeoFeatureSchema };
      if (id === "~/shared/visualizationSafety") return { visualizationUrl };
      throw new Error(`Unexpected dependency ${id}`);
    },
  });
  return module.exports as { fetchCollectionItems(input: string, signal?: AbortSignal): Promise<CollectionItems> };
}
const feature = (id: number) => ({
  type: "Feature",
  id,
  geometry: { type: "Point", coordinates: [8, 49] },
  properties: {},
});
const input = "/api/stadtlandzahl/api/collections/solar-plants/items/?area=081110000000&no_page=1";

test("an incomplete collection without a next link cannot be downloaded", async () => {
  const { fetchCollectionItems } = load(async () =>
    Response.json({ type: "FeatureCollection", numberMatched: 2, features: [feature(0)] }),
  );
  await assert.rejects(fetchCollectionItems(input), /Incomplete collection/);
});

test("overlapping or shifting collection pages cannot produce a complete-looking download", async () => {
  for (const changedTotal of [false, true]) {
    const { fetchCollectionItems } = load(async (url) => {
      const first = !url.searchParams.has("offset");
      const next = new URL(url);
      next.searchParams.set("offset", "1");
      return Response.json({
        type: "FeatureCollection",
        numberMatched: !first && changedTotal ? 3 : 2,
        features: [feature(!first && changedTotal ? 1 : 0)],
        next: first ? next.href : null,
      });
    });
    await assert.rejects(
      fetchCollectionItems(input),
      changedTotal ? /changed during pagination/ : /Duplicate collection feature/,
    );
  }
});

test("paginated exports pin filters, validate a late total and reject repeated anonymous rows", async () => {
  function pages(change?: (next: URL) => void, total = 2, overlap = false) {
    return load(async (url) => {
      const first = !url.searchParams.has("offset");
      const next = new URL(url);
      next.searchParams.set("offset", "1");
      change?.(next);
      const properties = first ? { name: "same", value: 1 } : { value: overlap ? 1 : 2, name: "same" };
      return Response.json({
        type: "FeatureCollection",
        features: [{ ...feature(0), id: undefined, properties }],
        ...(first ? { next: next.href } : { numberMatched: total }),
      });
    }).fetchCollectionItems(input + "&edition=2026&geojson_type=classified_network");
  }
  assert.equal((await pages()).numberMatched, 2);
  await assert.rejects(pages(undefined, 3), /Incomplete collection/);
  await assert.rejects(pages(undefined, 2, true), /Duplicate collection feature/);
  await assert.rejects(
    pages((url) => url.searchParams.delete("edition")),
    /Invalid collection pagination/,
  );
  await assert.rejects(
    pages((url) => url.searchParams.set("geojson_type", "other")),
    /Invalid collection pagination/,
  );
});

test("collection pagination has a total bound even with distinct next links", async () => {
  let count = 0;
  const { fetchCollectionItems } = load(async (url) => {
    assert.ok(++count <= 250);
    const next = new URL(url);
    next.searchParams.set("offset", String(count));
    return Response.json({ type: "FeatureCollection", features: [], next: next.href });
  });
  await assert.rejects(fetchCollectionItems(input), /Invalid collection pagination/);
  assert.equal(count, 250);
});

test("point maps follow OGC next links beyond the unpaged energy limit", async () => {
  const calls: number[] = [];
  const { fetchCollectionItems } = load(async (url, options) => {
    assert.equal(url.searchParams.has("no_page"), false);
    assert.equal(url.searchParams.get("limit"), "1000");
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
    const offset = Number(url.searchParams.get("offset") ?? 0);
    calls.push(offset);
    const count = Math.min(1000, 5001 - offset);
    const next = new URL(url);
    next.searchParams.set("offset", String(offset + count));
    return Response.json({
      type: "FeatureCollection",
      numberMatched: 5001,
      features: Array.from({ length: count }, (_, index) => feature(offset + index)),
      links: offset + count < 5001 ? [{ rel: "next", href: next.href }] : [],
    });
  });
  const result = await fetchCollectionItems(input);
  assert.equal(result.features.length, 5001);
  assert.equal(result.numberReturned, 5001);
  assert.deepEqual(calls, [0, 1000, 2000, 3000, 4000, 5000]);
  assert.equal(result.next, null);
});

for (const href of [
  "https://other.test/api/stadtlandzahl/api/collections/solar-plants/items/?area=081110000000",
  "/api/stadtlandzahl/api/collections/wind-turbines/items/?area=081110000000",
  "/api/stadtlandzahl/api/collections/solar-plants/items/?area=091110000000",
  "/api/stadtlandzahl/api/collections/solar-plants/items/?area=081110000000&limit=1000",
]) {
  test(`pagination refuses changed scope or loops: ${href}`, async () => {
    const { fetchCollectionItems } = load(async () =>
      Response.json({
        type: "FeatureCollection",
        features: [feature(1)],
        links: [{ rel: "next", href }],
      }),
    );
    await assert.rejects(fetchCollectionItems(input), /Invalid collection pagination link/);
  });
}

test("failed later pages reject the load instead of presenting a complete-looking partial map", async () => {
  let calls = 0;
  const { fetchCollectionItems } = load(async (url) => {
    if (++calls > 1) return new Response("unavailable", { status: 503 });
    const next = new URL(url);
    next.searchParams.set("offset", "1000");
    return Response.json({ type: "FeatureCollection", features: [feature(1)], next: next.href });
  });
  await assert.rejects(fetchCollectionItems(input), /HTTP 503/);
});

test("large road networks survive a 17-second upstream response and retain a finite deadline", async () => {
  let elapsed = 0;
  const deadlines: { controller: AbortController; time: number }[] = [];
  const advance = (milliseconds: number) => {
    elapsed += milliseconds;
    deadlines
      .filter((deadline) => deadline.time <= elapsed)
      .forEach(({ controller }) => {
        controller.abort(new DOMException("Timed out", "TimeoutError"));
      });
  };
  const { fetchCollectionItems } = load(
    async (url, options) => {
      assert.equal(url.searchParams.get("geojson_type"), "classified_network");
      advance(17000);
      options.signal?.throwIfAborted();
      return Response.json({ type: "FeatureCollection", features: [feature(1)] });
    },
    {
      timeout(milliseconds) {
        assert.ok(milliseconds <= 60000, "Geometry requests must remain bounded");
        const controller = new AbortController();
        deadlines.push({ controller, time: elapsed + milliseconds });
        return controller.signal;
      },
      any: AbortSignal.any,
    },
  );
  const result = await fetchCollectionItems(input + "&geojson_type=classified_network");
  assert.equal(result.features.length, 1);
  advance(60000);
  assert.equal(deadlines[0]?.controller.signal.aborted, true);
});

test("navigation cancellation aborts a pending collection load", async () => {
  const controller = new AbortController();
  const { fetchCollectionItems } = load(
    async (_url, options) =>
      new Promise((_resolve, reject) => {
        options.signal?.addEventListener("abort", () => reject(options.signal?.reason), { once: true });
      }),
  );
  const pending = fetchCollectionItems(input, controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
});

test("the production worker import emits a standalone JavaScript asset", async () => {
  const vite = (await import(
    frontend.resolve("vite")
  )) as typeof import("../../../src/frontend/node_modules/vite/dist/node/index.js");
  const component = readFileSync(
    new URL("../../../src/frontend/components/MapLibreRenderElement.vue", import.meta.url),
    "utf8",
  );
  const workerImport = /import mapLibreWorkerUrl from "([^"]+)"/.exec(component)?.[1];
  assert.ok(workerImport && workerImport.endsWith("?url"));
  const workerPath = frontend.resolve(workerImport.slice(0, -4));
  const entry = "\0map-worker-regression";
  const result = await vite.build({
    configFile: false,
    root: fileURLToPath(new URL("../../../src/frontend", import.meta.url)),
    logLevel: "silent",
    plugins: [
      {
        name: "worker-regression",
        resolveId: (id) => (id === entry ? entry : undefined),
        load: (id) =>
          id === entry
            ? `import worker from ${JSON.stringify(workerPath + "?url")}; export default worker;`
            : undefined,
      },
    ],
    build: { write: false, assetsInlineLimit: 0, rollupOptions: { input: entry } },
  });
  assert.ok(!Array.isArray(result) && "output" in result);
  const worker = result.output.find(
    (item) => item.type === "asset" && /maplibre-gl-worker.*\.mjs$/.test(item.fileName),
  );
  assert.ok(worker?.type === "asset", "Worker must be emitted, not inferred beside the library chunk");
  assert.equal(String(worker.source), readFileSync(workerPath, "utf8"));
});

test("the deployed cycling layers compile and run with a single working zoom binding", async () => {
  const lite = (await import(
    frontend.resolve("vega-lite")
  )) as typeof import("../../../src/frontend/node_modules/vega-lite/build/index.js");
  const vega = (await import(
    frontend.resolve("vega")
  )) as typeof import("../../../src/frontend/node_modules/vega-typings/index.js");
  const { expressionInterpreter } = (await import(frontend.resolve("vega-interpreter"))) as {
    expressionInterpreter: NonNullable<
      import("../../../src/frontend/node_modules/vega-embed/build/embed.js").EmbedOptions["expr"]
    >;
  };
  const fixture: unknown = JSON.parse(
    readFileSync(new URL("./fixtures/cycling-infrastructure-chart.json", import.meta.url), "utf8"),
  );
  const before = JSON.stringify(fixture);
  const { spec, enabled } = withNativeScaleZoom(fixture, "regression_zoom");
  assert.equal(enabled, true);
  assert.equal(JSON.stringify(fixture), before, "Keep the source specification immutable");
  const compiled = lite.compile(spec as Parameters<typeof lite.compile>[0]).spec;
  const view = new vega.View(vega.parse(compiled, undefined, { ast: true }), {
    renderer: "none",
    expr: expressionInterpreter,
  });
  try {
    await view.runAsync();
    assert.ok(view.scale("x").domain()[1] >= 90);
    await view.signal("regression_zoom_value", [0, 20]).runAsync();
    assert.deepEqual(view.scale("x").domain(), [0, 20]);
  } finally {
    view.finalize();
  }
});

test("authored scale interactions are preserved and non-Cartesian charts receive no automatic zoom", () => {
  const authored = { mark: "bar", params: [{ name: "author", select: "interval", bind: "scales" }] };
  assert.equal(withNativeScaleZoom(authored, "automatic").spec, authored);
  for (const spec of [
    { marks: [] },
    { mark: "arc", encoding: { theta: { field: "value", type: "quantitative" } } },
    { vconcat: [{ mark: "bar" }] },
    { mark: "bar", encoding: { x: { field: "label", type: "nominal" } } },
  ]) {
    assert.deepEqual(withNativeScaleZoom(spec, "automatic"), { spec, enabled: false });
  }
});

test("CMS catalog shares concurrent reads and serves short stale results only to the editor on transient failures", async () => {
  const source = readFileSync(
    new URL("../../../src/directus/extensions/custom-slk-interfaces/src/data-page-catalog/catalog.ts", import.meta.url),
    "utf8",
  );
  const module = {
    exports: {} as {
      getDataPageCatalog: (base?: string, allowStale?: boolean) => Promise<Array<{ id: string; title: string }>>;
    },
  };
  let now = 1000;
  let status = 200;
  let calls = 0;
  const fetcher = async () => {
    calls++;
    return status === 200
      ? Response.json({ collections: [{ id: "solar", title: { "de-DE": "Solar" } }] })
      : new Response("upstream unavailable", { status });
  };
  runInNewContext(
    ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
      .outputText,
    {
      module,
      exports: module.exports,
      fetch: fetcher,
      AbortSignal,
      structuredClone,
      Date: { now: () => now },
    },
  );
  const read = module.exports.getDataPageCatalog;
  const [first, second] = await Promise.all([read("http://frontend"), read("http://frontend", true)]);
  assert.equal(calls, 1, "Concurrent editor and validation reads share one upstream call");
  assert.deepEqual(first, [{ id: "solar", title: "Solar" }]);
  first[0]!.title = "Changed by caller";
  assert.equal(second[0]!.title, "Solar");
  assert.equal((await read("http://frontend"))[0]!.title, "Solar", "Callers cannot mutate cached validation data");
  status = 503;
  now += 31_000;
  const [editor, validation] = await Promise.allSettled([read("http://frontend", true), read("http://frontend")]);
  assert.equal(editor.status, "fulfilled", "Editor retains its recent successful list during a brief outage");
  assert.equal(validation.status, "rejected", "Saving cannot validate against stale-on-error metadata");
  assert.equal(calls, 3, "Failed refresh shares its manifest/fallback reads");
  status = 401;
  await assert.rejects(read("http://frontend", true), "Credentials errors must not be hidden by stale data");
  status = 503;
  now += 300_000;
  await assert.rejects(read("http://frontend", true), "Stale metadata has a finite lifetime");
  await assert.rejects(read("http://other", true), "Never reuse metadata across configured service URLs");
});

test("network bars share map colors and update their neutral class through the live theme signal", async () => {
  const { asRecord } = await import("../../../src/frontend/shared/visualization.js");
  const { withCollectionBarAxes } = await import("../../../src/frontend/shared/collectionChartAxes.js");
  const networkColors = await import("../../../src/frontend/shared/collectionNetworkColors.js");
  const source = readFileSync(new URL("../../../src/frontend/utils/collectionChartTheme.ts", import.meta.url), "utf8");
  const module = { exports: {} as Record<string, any> };
  runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, {
    module,
    exports: module.exports,
    require: (id: string) => {
      if (id === "~/shared/visualization") return { asRecord };
      if (id === "~/shared/collectionChartAxes") return { withCollectionBarAxes };
      if (id === "~/shared/collectionNetworkColors") return networkColors;
      throw new Error(`Unexpected dependency ${id}`);
    },
  });
  const lite = await import(frontend.resolve("vega-lite"));
  const vega = await import(frontend.resolve("vega"));
  const { expressionInterpreter } = await import(frontend.resolve("vega-interpreter"));
  const range = ["#111111", "#2563eb", "#16a34a"];
  const authored = {
    data: {
      values: [
        { kind: "car_only", value: 10 },
        { kind: "car_with_cycle_facility", value: 5 },
        { kind: "cycle_only", value: 0 },
      ],
    },
    mark: "bar",
    encoding: {
      x: { field: "value", type: "quantitative" },
      y: { field: "kind", type: "nominal" },
      color: {
        field: "kind",
        type: "nominal",
        scale: { domain: ["car_only", "car_with_cycle_facility", "cycle_only"], range },
      },
    },
  };
  for (const native of [false, true]) {
    const input = native ? lite.compile(authored).spec : authored;
    const before = JSON.stringify(input);
    const themed = module.exports.withCollectionChartTheme(input, "networkTheme");
    const compiled = native ? themed : lite.compile(themed).spec;
    const spec = module.exports.withCollectionChartThemeSignal(compiled, "networkTheme", false);
    const view = new vega.View(vega.parse(spec, undefined, { ast: true }), {
      renderer: "none",
      expr: expressionInterpreter,
    });
    try {
      await view.runAsync();
      assert.deepEqual(view.scale("color").range(), range);
      await view.signal("networkTheme", module.exports.collectionChartPalette(true)).runAsync();
      assert.deepEqual(view.scale("color").range(), ["#ffffff", "#2563eb", "#16a34a"]);
      await view.signal("networkTheme", module.exports.collectionChartPalette(false)).runAsync();
      assert.deepEqual(view.scale("color").range(), range);
      assert.equal(JSON.stringify(input), before);
    } finally {
      view.finalize();
    }
  }
});

test("regional KPI bands use inclusive upper limits and the same direction in score bars", async () => {
  const { thresholdClass, thresholdColor, thresholdZones } = await import("../../../src/frontend/shared/thresholds.js");
  const thresholds = { orange: 90, yellow: 60, lightgreen: 40, darkgreen: 20 };
  for (const [value, expected] of [
    [0, "darkgreen"],
    [20, "darkgreen"],
    [20.1, "lightgreen"],
    [40, "lightgreen"],
    [40.1, "yellow"],
    [60, "yellow"],
    [60.1, "orange"],
    [90, "orange"],
    [90.1, "red"],
  ] as const)
    assert.equal(thresholdClass(value, thresholds), expected);
  assert.equal(thresholdClass(null, thresholds), null);
  assert.equal(thresholdClass(Number.NaN, thresholds), null);
  assert.equal(thresholdColor(null, thresholds), "#006e94");
  assert.deepEqual(
    thresholdZones(thresholds, 126).map((zone) => zone.color),
    ["darkgreen", "lightgreen", "yellow", "orange", "red"],
  );
  assert.ok(Math.abs(thresholdZones(thresholds, 126).reduce((sum, zone) => sum + zone.width, 0) - 100) < 1e-8);
  assert.equal(thresholdClass(3, { orange: 3, yellow: 3.5, lightgreen: 4.5, darkgreen: 5.5 }), "orange");
  assert.deepEqual(
    thresholdZones({ orange: 3, yellow: 3.5, lightgreen: 4.5, darkgreen: 5.5 }, 8).map((zone) => zone.color),
    ["red", "orange", "yellow", "lightgreen", "darkgreen"],
  );
});
