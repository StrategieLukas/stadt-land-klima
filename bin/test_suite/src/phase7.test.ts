import { loggingModule } from "./lib/loggingModules.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync, readdirSync } from "node:fs";
import {
  BLOCK_DEFINITIONS,
  parseEditorBlocks,
  createEditorBlock,
  nestedBlocks,
} from "../../../src/frontend/shared/editorBlocks.js";
import { StoredDraftSchema, PersistenceResponseSchema } from "../../../src/frontend/shared/contracts/editor.js";
import {
  visualizationUrl,
  checkedVisualizationSpec,
  checkedMapStyle,
  safeVisualizationLoader,
} from "../../../src/frontend/shared/visualizationSafety.js";
import { requestErrorStatus } from "../../../src/frontend/shared/requestError.js";
import { firstKpiElement } from "../../../src/frontend/utils/dataProducts.js";
const frontend = createRequire(new URL("../../../src/frontend/package.json", import.meta.url));

test("registered editor bundles and prop/nested names match every maintained block component", () => {
  const root = new URL("../../../src/frontend/components/Blokkli/", import.meta.url);
  const found = new Set<string>();
  for (const name of readdirSync(root, { recursive: true, encoding: "utf8" }).filter((name) =>
    name.endsWith("/index.vue"),
  )) {
    const source = readFileSync(new URL(name, root), "utf8");
    const bundle = /bundle:\s*['"]([^'"]+)/.exec(source)?.[1];
    assert.ok(bundle, name);
    found.add(bundle);
    assert.ok(Object.hasOwn(BLOCK_DEFINITIONS, bundle), name);
    const definition = BLOCK_DEFINITIONS[bundle as keyof typeof BLOCK_DEFINITIONS];
    const props = /defineProps<\{([\s\S]*?)\}>/.exec(source)?.[1] ?? "";
    for (const field of [...definition.text, ...definition.nested])
      assert.match(props, new RegExp("\\b" + field + "\\??:"), name + ": " + field);
    assert.doesNotMatch(source, /mockProps:\s*\(\)\s*=>\s*\(/, name);
  }
  assert.deepEqual([...found].sort(), Object.keys(BLOCK_DEFINITIONS).sort());
});

test("block JSON checks discriminants, text fields, visibility, nested shape, duplicates and unsafe keys without truncation", () => {
  const heading = { uuid: "heading", bundle: "heading", props: { text: "Existing" } };
  const valid = parseEditorBlocks([
    { uuid: "container", bundle: "container", props: { blocks: [heading], values: [{ value: 42 }] } },
  ]);
  assert.equal(nestedBlocks(valid[0]!, "blocks")?.[0]?.isVisible, true);
  assert.deepEqual(valid[0]!.props.values, [{ value: 42 }]);
  for (const input of [
    [null],
    [{ ...heading, bundle: "missing" }],
    [{ ...heading, isVisible: 0 }],
    [{ ...heading, props: { text: {} } }],
    [{ ...heading, props: [] }],
    [heading, heading],
    [{ uuid: "form", bundle: "form", props: { fields: ["invalid"] } }],
    JSON.parse('[{"uuid":"a","bundle":"text","props":{"__proto__":{"polluted":true}}}]'),
  ])
    assert.throws(() => parseEditorBlocks(input));
  assert.throws(() => parseEditorBlocks([{ ...heading, options: { weight: Infinity } }]));
  assert.throws(() => parseEditorBlocks(Array.from({ length: 501 }, (_, i) => ({ ...heading, uuid: String(i) }))));
  const cycle: Record<string, unknown> = {};
  cycle.self = cycle;
  assert.throws(() => parseEditorBlocks([{ ...heading, props: cycle }]));
  assert.equal(createEditorBlock("form_field").props.label?.length, 0);
});

test("draft and persistence contracts reject malformed history and revision data", () => {
  const draft = { blocks: [], mutations: [{ pluginId: "edit" }], currentIndex: 0, ownerId: "editor" };
  assert.equal(StoredDraftSchema.safeParse(draft).success, true);
  for (const extra of [
    { mutations: ["bad"] },
    { currentIndex: 1 },
    { currentIndex: -2 },
    { baseRevision: 123 },
    { ownerId: {} },
  ])
    assert.equal(StoredDraftSchema.safeParse({ ...draft, ...extra }).success, false);
  assert.equal(PersistenceResponseSchema.safeParse({ blocks: [], revision: "revision" }).success, true);
  for (const response of [{ blocks: [], revision: "" }, { blocks: "bad", revision: "revision" }, { blocks: [] }])
    assert.equal(PersistenceResponseSchema.safeParse(response).success, false);
});

test("visualization URLs reject executable/file schemes, credentials and private application endpoints", () => {
  const origin = "https://site.example";
  for (const value of [
    "javascript:alert(1)",
    "data:text/html,test",
    "file:///etc/passwd",
    "//evil.example/test",
    "https://user:pass@example.org/data",
    " https://example.org",
    "/api/candidate/token",
    "/api/%63andidate/token",
    "/%61pi/candidate/token",
    "/api/%",
    "/api/submit-feedback",
    "/api/register-municipality",
    "/api/newsletter-subscribe",
    "/elections/thesen/token",
    "/api/public/../../api/candidate/token",
  ])
    assert.throws(() => visualizationUrl(value, origin), value);
  for (const value of [
    "/api/public/chart-data/id",
    "/api/stadtlandzahl/api/collections/data/",
    "/api/carto-basemap?asset=tile",
    "https://data.example.org/data.json",
    "/projects/example",
  ])
    assert.equal(visualizationUrl(value, origin), value);
});

test("Vega configurations retain native expressions/composition but cannot replace application embed options", () => {
  const input = {
    width: { step: 20 },
    title: ["First", "Second"],
    layer: [{ mark: "bar", data: { values: [{ url: "arbitrary user data" }] } }],
    usermeta: {
      description: "Keep",
      embedOptions: { ast: false, actions: true, loader: { http: { credentials: "include" } } },
    },
  };
  const result = checkedVisualizationSpec(input);
  assert.deepEqual("width" in result ? result.width : undefined, { step: 20 });
  assert.deepEqual(result.title, ["First", "Second"]);
  assert.deepEqual(result.usermeta, { description: "Keep" });
  assert.ok(input.usermeta.embedOptions);
  for (const input of [
    [],
    { notASpec: true },
    { mark: "bar", data: { url: "javascript:alert(1)" } },
    { marks: [], data: [{ url: "file:///etc/passwd" }] },
  ])
    assert.throws(() => checkedVisualizationSpec(input));
});

test("the real Vega loader retains URL checks for dynamic loads, drops credentials and refuses redirects/files", async () => {
  const vega = (await import(
    frontend.resolve("vega")
  )) as typeof import("../../../src/frontend/node_modules/vega-typings/index.js");
  const requests: RequestInit[] = [];
  const original = vega.loader();
  original.http = async (_url, options) => {
    requests.push(options);
    return "[]";
  };
  const loader = safeVisualizationLoader(original, "https://site.example");
  assert.equal(await loader.load("https://data.example.org/data.json"), "[]");
  assert.equal(requests[0]?.credentials, "omit");
  assert.equal(requests[0]?.redirect, "error");
  await assert.rejects(loader.load("/api/candidate/token"));
  await assert.rejects(loader.sanitize("javascript:alert(1)", { context: "href" }));
  await assert.rejects(loader.file("/etc/passwd"));
  assert.equal(requests.length, 1);
});

test("installed Vega interpreter runs native and compiled Vega-Lite specifications with normal expressions", async () => {
  const vega = (await import(
    frontend.resolve("vega")
  )) as typeof import("../../../src/frontend/node_modules/vega-typings/index.js");
  const lite = (await import(
    frontend.resolve("vega-lite")
  )) as typeof import("../../../src/frontend/node_modules/vega-lite/build/index.js");
  const { expressionInterpreter } = (await import(frontend.resolve("vega-interpreter"))) as {
    expressionInterpreter: NonNullable<
      import("../../../src/frontend/node_modules/vega-embed/build/embed.js").EmbedOptions["expr"]
    >;
  };
  const compiled = lite.compile({
    mark: "bar",
    data: { values: [{ value: 2 }] },
    encoding: { x: { field: "value", type: "quantitative" } },
  }).spec;
  const native = { signals: [{ name: "result", update: "2 + 3" }], marks: [] };
  for (const spec of [native, compiled]) {
    const checked = checkedVisualizationSpec(spec);
    const runtime = vega.parse(
      checked as import("../../../src/frontend/node_modules/vega-typings/index.js").Spec,
      undefined,
      { ast: true },
    );
    const view = new vega.View(runtime, { renderer: "none", expr: expressionInterpreter });
    try {
      await view.runAsync();
      if (spec === native) assert.equal(view.signal("result"), 5);
    } finally {
      view.finalize();
    }
  }
});

test("the installed MapLibre validator rejects malformed layers, unsafe source URLs and invalid geometry", () => {
  const valid = {
    version: 8,
    sources: { features: { type: "geojson", data: { type: "FeatureCollection", features: [] } } },
    layers: [{ id: "points", type: "circle", source: "features", paint: { "circle-radius": 5 } }],
  };
  assert.equal(checkedMapStyle(valid).version, 8);
  for (const input of [
    { ...valid, version: 1 },
    { ...valid, layers: [{ id: "bad", type: "not-a-layer" }] },
    { ...valid, glyphs: "javascript:alert(1)" },
    { ...valid, sources: { features: { type: "geojson", data: "file:///etc/passwd" } } },
    { ...valid, sources: { features: { type: "geojson", data: { type: "Point", coordinates: ["bad", 2] } } } },
  ])
    assert.throws(() => checkedMapStyle(input));
});

test("legacy KPI aliases retain valid configuration and reject malformed field/threshold payloads", () => {
  const collection = {
    render_config: { primary_kpi: { field: "total", title: { "de-DE": "Total" }, thresholds: { good: 1 } } },
  };
  assert.equal(firstKpiElement(collection)?.field, "total");
  assert.equal(firstKpiElement({ render_config: { primary_kpi: { field: { bad: true } } } }), null);
});

test("publish conflict detection narrows standard SDK/ofetch failures without reflecting their data", () => {
  for (const error of [{ status: 409 }, { statusCode: 409 }, { response: { status: 409 } }])
    assert.equal(requestErrorStatus(error), 409);
  for (const error of [null, {}, { status: "409" }, { response: {} }])
    assert.equal(requestErrorStatus(error), undefined);
});

test("remote image envelopes accept supported base64 images and reject malformed media metadata", async () => {
  const { ImagePayloadSchema } = await import("../../../src/frontend/shared/contracts/slz.js");
  assert.deepEqual(ImagePayloadSchema.parse({ data: " aGVsbG8=\n", encoding: "base64" }), {
    data: "aGVsbG8=",
    encoding: "base64",
    content_type: "image/png",
  });
  for (const input of [
    { data: {} },
    { data: "aGVsbG8=", content_type: "text/html" },
    { data: "aGVsbG8=", encoding: "binary" },
    { data: "" },
  ])
    assert.equal(ImagePayloadSchema.safeParse(input).success, false);
});

test("campaign assemblies preserve the entire NRW text and every nested submission field", async () => {
  const { nrwCampaign, source } = await import("../../../src/directus/cli/tasks/special/nrw2027.ts");
  const { extractBlockText } = await import("../../../src/frontend/shared/searchDocumentContent.ts");
  const { contentDescription } = await import("../../../src/frontend/shared/seo.ts");
  const [story] = parseEditorBlocks(nrwCampaign());
  assert.ok(story?.bundle === "campaign_story");
  const chapters = story.props.chapters!;
  const blocks = chapters.flatMap((chapter) => nestedBlocks(chapter, "blocks") ?? []);
  const form = blocks.find((block) => block.bundle === "form");
  assert.ok(form);
  assert.equal(form.options.notificationEmail, "nrw@stadt-land-klima.de");
  assert.equal(form.options.sendCopy, false);
  assert.deepEqual(
    form.props.fields?.map((field) => field.options.fieldName),
    ["name", "email", "municipality", "initiative", "dates", "participants", "venue", "priorities"],
  );
  const citations = blocks.filter((block) => block.bundle === "citation");
  assert.equal(citations.length, 3);
  assert.ok(citations.every((block) => !block.props.quote && !block.props.attribution));
  assert.equal(blocks.filter((block) => block.bundle === "campaign_action").length, 4);
  const { parseDocument, DomUtils } = frontend("htmlparser2");
  const normalize = (text: string) => text.replace(/\s+/g, " ").trim();
  const original = parseDocument(source.contents);
  const rendered = normalize(extractBlockText(story.bundle, story.props));
  let start = 0;
  for (const node of original.children) {
    const paragraph = normalize(DomUtils.textContent(node));
    if (!paragraph) continue;
    const index = rendered.indexOf(paragraph, start);
    assert.ok(index >= start, paragraph);
    start = index + paragraph.length;
  }
  assert.ok(contentDescription(null, [story]).includes("Ihr habt Lust"));
  assert.match(JSON.stringify(story), /0528a3c5-6938-4b8b-b7eb-33a1a506d5ee/);
  assert.doesNotMatch(JSON.stringify(story), /50[. ]?000/);
});

test("campaign graphs filter by region, deduplicate municipalities and keep unpublished scores private", async () => {
  const { regionalAssessments, publishedScores } = await import("../../../src/frontend/utils/campaign.ts");
  const row = (ars: string | null, published: boolean, score: number | null) => ({
    published,
    percentage_rated: published ? 100 : 10,
    score_total: score,
    municipality: { name: "Stadt", slug: "stadt", geolocation: null, ars, municipality_type: null },
  });
  const scores = [
    row("051", true, 0),
    row("051", true, 99),
    row("052", false, 98),
    row("053", true, null),
    row(null, true, 52),
    row("06", true, 82),
  ];
  const region = regionalAssessments(scores, "05");
  assert.equal(region.length, 3);
  assert.deepEqual(
    publishedScores(region).map((item) => item.score),
    [0],
  );
  assert.deepEqual(regionalAssessments(scores, ""), []);
});

test("the actual MapLibre component validates its constructed style before creating a map", async () => {
  const ts = frontend("typescript") as typeof import("typescript");
  const { runInNewContext } = await import("node:vm");
  const vue = frontend("vue") as typeof import("../../../src/frontend/node_modules/vue/dist/vue.js");
  const compiler = frontend(
    "@vue/compiler-sfc",
  ) as typeof import("../../../src/frontend/node_modules/@vue/compiler-sfc/dist/compiler-sfc.js");
  const { descriptor } = compiler.parse(
    readFileSync(new URL("../../../src/frontend/components/MapLibreRenderElement.vue", import.meta.url), "utf8"),
  );
  const source = compiler
    .compileScript(descriptor, { id: "map-boundary" })
    .content.replaceAll("import.meta.client", "true");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  type State = Record<string, any>;
  const geometry = await import("../../../src/frontend/shared/contracts/geometry.js");
  const helpers = await import("../../../src/frontend/shared/visualization.js");
  const safety = await import("../../../src/frontend/shared/visualizationSafety.js");
  for (const [invalid, dark, tiled] of [
    [false, false, false],
    [false, true, false],
    [true, false, false],
    [false, false, true],
    [false, true, true],
  ]) {
    const created: State[] = [];
    const downloads: string[] = [];
    let workerUrl = "";
    let failTile: ((event: State) => void) | undefined;
    const module = { exports: {} as State };
    const mapModule = {
      addProtocol() {},
      setWorkerUrl(url: string) {
        workerUrl = url;
      },
      Map: class {
        constructor(options: State) {
          assert.equal(workerUrl, "/_nuxt/maplibre-worker-test.mjs");
          created.push(options);
        }
        addControl() {}
        once() {}
        on(name: string, handler: (event: State) => void) {
          if (name === "error") failTile = handler;
        }
        remove() {}
      },
      NavigationControl: class {},
      Popup: class {
        remove() {}
      },
    };
    const dependencies: State = {
      vue: { ...vue, onMounted() {}, onBeforeUnmount() {} },
      "~/shared/collectionNetworkColors": await import("../../../src/frontend/shared/collectionNetworkColors.js"),
      "~/shared/visualizationSafety": safety,
      "~/shared/visualization": helpers,
      "~/shared/contracts/geometry": geometry,
      "~/composables/useCartoBasemap": { cartoBasemapProxyUrl: (url: string) => url },
      "~/utils/collectionMapTiles": await import("../../../src/frontend/utils/collectionMapTiles.js"),
      "~/utils/collectionItems": {
        isCollectionItemsUrl: (url: string) => new URL(url).pathname.endsWith("/items/"),
        fetchCollectionItems: async (url: string) => {
          downloads.push(url);
          throw new Error("Simulated collection failure");
        },
      },
      "~/utils/visualizationExport": {},
      "~/utils/collectionChartTheme": await import("../../../src/frontend/utils/collectionChartTheme.js"),
      "@iconify/vue": { Icon: {} },
      "maplibre-gl": mapModule,
      "maplibre-gl/dist/maplibre-gl.css": {},
      "maplibre-gl/dist/maplibre-gl-worker.mjs?url": "/_nuxt/maplibre-worker-test.mjs",
    };
    runInNewContext(compiled, {
      module,
      exports: module.exports,
      require: (id: string) => {
        const logging = loggingModule(id);
        if (logging && !(id in dependencies)) return logging;
        assert.ok(id in dependencies, "Unexpected import: " + id);
        return dependencies[id];
      },
      console: { warn() {} },
      useNuxtApp: () => ({ $t: (key: string) => key }),
      useTheme: () => ({ isDark: vue.ref(dark) }),
      document: { documentElement: { dataset: { theme: dark ? "staedteChallengeDark" : "staedteChallemgeTheme" } } },
      requestAnimationFrame() {},
      window: { location: { origin: "https://site.example" } },
      URL,
      URLSearchParams,
      AbortController,
    });
    const component = module.exports.default;
    const exposed = component.setup(
      {
        ars: "110000000000",
        element: {
          plot_id: "map",
          type: "map",
          vegalite_spec: null,
          ...(tiled
            ? {
                maplibre_tile_spec: {
                  renderer: "maplibre",
                  version: 2,
                  bounds: [13, 52, 14, 53],
                  sources: {
                    features: {
                      type: "vector",
                      tiles: ["https://data.example/tiles/{z}/{x}/{y}.pbf"],
                      minzoom: 10,
                      maxzoom: 16,
                      promoteId: "feature_id",
                    },
                  },
                  layers: [{ id: "network", type: "line", source: "features", "source-layer": "features" }],
                },
              }
            : {}),
          maplibre_spec: {
            ...(tiled
              ? {
                  sources: {
                    features: {
                      type: "geojson",
                      data:
                        "/api/stadtlandzahl/api/collections/cycleway-infrastructure/items/?edition=1" +
                        (dark ? "&area=110000000000" : ""),
                    },
                  },
                }
              : {}),
            renderer: "maplibre",
            version: 1,
            layers: invalid ? [{ id: "invalid", type: "not-supported" }] : [],
          },
        },
      },
      { expose() {} },
    ) as State;
    const colors = [
      "match",
      ["get", "classification"],
      "car_only",
      "#111111",
      "car_with_cycle_facility",
      "#2563eb",
      "cycle_only",
      "#16a34a",
      "#9ca3af",
    ];
    const layer = exposed.themeLayer({ id: "network", type: "line", paint: { "line-color": colors } });
    assert.deepEqual(JSON.parse(JSON.stringify(layer.paint["line-color"])), [
      "match",
      ["get", "classification"],
      "car_only",
      dark ? "#ffffff" : "#111111",
      "car_with_cycle_facility",
      "#2563eb",
      "cycle_only",
      "#16a34a",
      "#9ca3af",
    ]);
    assert.equal(colors[3], "#111111", "Theme conversion must preserve the authored expression");
    const band = ["step", ["coalesce", ["get", "mean_travel_time_minutes"], -1e30], "#2d9e5a", 20, "#90e0a0"];
    const regional = exposed.themeLayer({
      id: "map-regional-travel-times",
      type: "line",
      paint: { "line-color": band },
    });
    assert.deepEqual(JSON.parse(JSON.stringify(regional.paint["line-color"])), [
      "case",
      ["==", ["typeof", ["get", "mean_travel_time_minutes"]], "number"],
      band,
      "#9ca3af",
    ]);
    const origin = { type: "Feature", geometry: { type: "Point", coordinates: [8, 49] } };
    const destination = {
      type: "Feature",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [7, 48],
            [10, 48],
            [10, 51],
            [7, 48],
          ],
        ],
      },
    };
    assert.deepEqual(JSON.parse(JSON.stringify(exposed.combinedGeoJsonBounds([origin, destination]))), [
      [7, 48],
      [10, 51],
    ]);
    assert.equal(exposed.combinedGeoJsonBounds([null, { type: "FeatureCollection", features: [] }]), null);
    exposed.containerRef.value = {};
    await exposed.renderMap();
    assert.equal(created.length, invalid ? 0 : 1);
    assert.equal(exposed.error.value, invalid);
    if (invalid) assert.equal(exposed.loading.value, false);
    else assert.equal(created[0]?.style.version, 8);
    if (tiled) {
      assert.equal(created[0]?.style.sources.features.type, "vector");
      assert.equal("data" in created[0]?.style.sources.features, false);
      assert.equal(created[0]?.minZoom, 10);
      assert.deepEqual(JSON.parse(JSON.stringify(created[0]?.bounds)), [
        [13, 52],
        [14, 53],
      ]);
      // A vector map frames from publication-owned bounds and never fetches the fallback feature list.
      await exposed.fitToFeatureData();
      exposed.mapReady.value = true;
      exposed.loading.value = false;
      assert.equal(exposed.canExport.value, true);
      assert.deepEqual(downloads, []);
      const scoped =
        "https://site.example/api/stadtlandzahl/api/collections/cycleway-infrastructure/items/?edition=1&area=110000000000";
      assert.equal(exposed.resolvedFeatureApiUrl.value, scoped);
      for (const suffix of ["&area=081110000000", "&area=", "&area=1&area=2", "#download"]) {
        const input = scoped.split("&area=")[0]! + suffix;
        const url = new URL(exposed.scopedDataUrl(input, "110000000000"));
        assert.deepEqual(url.searchParams.getAll("area"), ["110000000000"]);
        assert.equal(url.searchParams.get("edition"), "1");
        assert.equal(url.hash, suffix.startsWith("#") ? suffix : "");
      }
      await exposed.downloadData();
      assert.deepEqual(downloads, [scoped]);
      assert.equal(exposed.downloadFailed.value, true);
      assert.ok(failTile);
      failTile({ error: new Error("Unavailable tile"), sourceId: "features" });
      assert.equal(exposed.error.value, true);
      assert.equal(exposed.canExport.value, false);
      await exposed.renderMap();
      assert.equal(exposed.error.value, false);
      assert.equal(exposed.downloadFailed.value, false);
    }
    exposed.destroyMap();
  }
});

test("tile map selection validates bounds and keeps the existing GeoJSON fallback", async () => {
  const { preferredMapSpec, tileMapBounds } = await import("../../../src/frontend/utils/collectionMapTiles.js");
  const original = { renderer: "maplibre", version: 1 };
  const element = { plot_id: "network", type: "map" as const, vegalite_spec: null, maplibre_spec: original };
  const tiled = {
    renderer: "maplibre",
    version: 2,
    bounds: [13, 52, 14, 53],
    sources: { features: { type: "vector", tiles: ["https://data.example/{z}/{x}/{y}.pbf"] } },
  };
  assert.equal(preferredMapSpec(element), original);
  assert.equal(preferredMapSpec({ ...element, maplibre_tile_spec: tiled }), tiled);
  assert.deepEqual(tileMapBounds(tiled), [
    [13, 52],
    [14, 53],
  ]);
  for (const bounds of [
    [14, 52, 13, 53],
    [13, 52, Infinity, 53],
    [13, 52],
    [-181, 52, 14, 53],
  ])
    assert.equal(preferredMapSpec({ ...element, maplibre_tile_spec: { ...tiled, bounds } }), original);
});

test("upstream payload rewriting preserves native tile placeholders and their publication scope", async () => {
  const ts = frontend("typescript") as typeof import("typescript");
  const { runInNewContext } = await import("node:vm");
  const availability = await import("../../../src/frontend/server/utils/stadtlandzahlAvailability.js");
  const source = readFileSync(new URL("../../../src/frontend/server/utils/stadtlandzahl.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  type Rewriter = { rewriteStadtlandzahlPayload(value: unknown): unknown };
  const module = { exports: {} as Rewriter };
  runInNewContext(compiled, {
    exports: module.exports,
    module,
    require: () => availability,
    URL,
    useRuntimeConfig: () => ({ stadtlandzahlBaseUrl: "https://slz.example" }),
  });
  const path =
    "/api/collections/cycleway-infrastructure/maps/map-classified-network/tiles/{z}/{x}/{y}.pbf?area=110000000000&edition=2";
  assert.deepEqual(
    JSON.parse(
      JSON.stringify(
        module.exports.rewriteStadtlandzahlPayload({
          maplibre_tile_spec: { sources: { features: { tiles: ["https://slz.example" + path] } } },
        }),
      ),
    ),
    { maplibre_tile_spec: { sources: { features: { tiles: ["/api/stadtlandzahl" + path] } } } },
  );
});

test("detail tiles retry transient responses, preserve bytes and cancel when the viewport changes", async (context) => {
  const { detailTileRequest, loadDetailTile } = await import("../../../src/frontend/utils/collectionMapTiles.js");
  const path =
    "/api/stadtlandzahl/api/collections/public-transport-scores/maps/map-scores/tiles/10/550/336.pbf?area=110000000000&edition=2";
  const request = { url: detailTileRequest(path) };
  const calls: string[] = [];
  const deadlines: number[] = [];
  const deadline = new AbortController();
  context.mock.method(AbortSignal, "timeout", (milliseconds: number) => {
    deadlines.push(milliseconds);
    return deadline.signal;
  });
  const responses = [503, 200, 409, 502, 504];
  context.mock.method(globalThis, "fetch", async (url: string) => {
    calls.push(url);
    return new Response(new Uint8Array([0, 255, 1]), { status: responses.shift()! });
  });
  assert.equal(detailTileRequest("https://elsewhere.test/tiles/1.pbf"), "https://elsewhere.test/tiles/1.pbf");
  await assert.rejects(
    loadDetailTile({ url: "slz-detail:///api/private" }, new AbortController()),
    /Invalid detail tile/,
  );
  const loaded = await loadDetailTile(request, new AbortController());
  assert.deepEqual([...new Uint8Array(loaded.data)], [0, 255, 1]);
  await assert.rejects(loadDetailTile(request, new AbortController()), { status: 409 });
  const controller = new AbortController();
  const pending = loadDetailTile(request, controller);
  await new Promise<void>((resolve) => setImmediate(resolve));
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  const delayed = loadDetailTile(request, new AbortController());
  await new Promise<void>((resolve) => setImmediate(resolve));
  deadline.abort(new DOMException("Tile deadline", "TimeoutError"));
  await assert.rejects(delayed, { name: "TimeoutError" });
  assert.deepEqual(calls, [path, path, path, path, path]);
  assert.deepEqual(deadlines, [40_000, 40_000, 40_000, 40_000], "one total deadline per tile, shared across retries");
});

test("application sources keep mail transports and provider send APIs out of Nuxt and Directus extensions", () => {
  for (const folder of ["frontend", "directus/extensions", "directus/cli", "directus/flows"]) {
    const root = new URL("../../../src/" + folder + "/", import.meta.url);
    function inspect(directory: URL) {
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (entry.name.startsWith(".") || ["node_modules", "dist", "coverage"].includes(entry.name)) continue;
        const path = new URL(encodeURIComponent(entry.name) + (entry.isDirectory() ? "/" : ""), directory);
        if (entry.isDirectory()) inspect(path);
        else if (entry.isFile() && /(?:\.[cm]?[jt]s|\.vue|\.yaml|^package\.json)$/.test(entry.name)) {
          const source = readFileSync(path, "utf8");
          const transports =
            /["'`](?:nodemailer|smtp-connection|@sendgrid\/mail|mailgun\.js|@aws-sdk\/client-sesv?2?)["'`]|\.sendMail\s*\(/i;
          const resendClient = /(?:from\s*|(?:require|import)\s*\(\s*)["'`]resend["'`]|"resend"\s*:/;
          const listmonkDelivery = /\/api\/(?:public\/subscription|subscribers\/[^/\s]+\/optin|tx)\b/i;
          for (const forbidden of [transports, resendClient, listmonkDelivery]) {
            assert.doesNotMatch(source, forbidden, path.pathname);
          }
        }
      }
    }
    inspect(root);
  }
});
