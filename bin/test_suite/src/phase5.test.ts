import { historyVersions, measureHistoryRows } from "../../../src/frontend/shared/measureHistory.js";
import { MeasureComparisonSchema } from "../../../src/frontend/shared/contracts/municipality.js";
import { PUBLIC_NUXT_ROUTES } from "../../../src/frontend/shared/publicRoutes.js";
import { olderAreaRatingLabel } from "../../../src/frontend/shared/areaSearchPresentation.js";
import { isRaster } from "../../../src/frontend/shared/utils.js";
import { cmsImageUrl, webImageUrl } from "../../../src/frontend/shared/webImage.js";
import { jobCompensation } from "../../../src/frontend/shared/jobCompensation.js";
import { withCollectionBarAxes } from "../../../src/frontend/shared/collectionChartAxes.js";
import { prepareButtonIcons } from "../../../src/frontend/utils/buttonIcons.js";
import { loggingModule } from "./lib/loggingModules.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { betterMeasureExamples } from "../../../src/frontend/shared/measureExamples.js";
import { parseGeoData, parseGeoCenter } from "../../../src/frontend/shared/contracts/geometry.js";
import { ContentResponseSchema } from "../../../src/frontend/shared/contracts/search.js";
import { treemapDatum } from "../../../src/frontend/shared/treemap.js";
import { attachVisualizationData, cloneVisualization } from "../../../src/frontend/shared/visualization.js";
import { requestErrorData, requestErrorMessage, captchaEventData } from "../../../src/frontend/shared/requestError.js";
import { resolveBlokkliInternalLink, getBlokkliBlockId } from "../../../src/frontend/utils/blokkliLinks.js";
import { BETTERPLACE_PROJECT_URL, getBetterplaceWidgetUrl } from "../../../src/frontend/shared/donation.js";
import { legacyImageButton } from "../../../src/frontend/utils/legacyImageButtons.js";
import { legacyCmsHtml } from "../../../src/frontend/utils/legacyCmsHtml.js";
import { collectionCoverImage } from "../../../src/frontend/utils/dataProducts.js";
import { imageCreditParts } from "../../../src/frontend/utils/dataAttribution.js";
import { sanitizeHtml } from "../../../src/frontend/utils/sanitizeHtml.js";
import { parse as parseYaml } from "yaml";

const frontend = createRequire(new URL("../../../src/frontend/package.json", import.meta.url));
// The harness executes the actual SFC script/template with Vue, without a browser/server per assertion.
const vue = frontend("vue") as typeof import("../../../src/frontend/node_modules/vue/dist/vue.js");
const compiler = frontend(
  "@vue/compiler-sfc",
) as typeof import("../../../src/frontend/node_modules/@vue/compiler-sfc/dist/compiler-sfc.js");
const ssr = frontend(
  "@vue/server-renderer",
) as typeof import("../../../src/frontend/node_modules/@vue/server-renderer/dist/server-renderer.js");
const componentRoot = new URL("../../../src/frontend/components/", import.meta.url);
function load(name: string, globals: Record<string, unknown> = {}, dependencies: Record<string, unknown> = {}) {
  const { descriptor, errors } = compiler.parse(readFileSync(new URL(name, componentRoot), "utf8"));
  assert.deepEqual(errors, []);
  const script = compiler.compileScript(descriptor, { id: name, inlineTemplate: true });
  const compiled = ts.transpileModule(
    script.content
      .replace(/import\.meta\.glob(?:<string>)?\(/g, "__viteGlob(")
      .replaceAll("import.meta.blokkliEditing", "false"),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    },
  );
  const module = { exports: { default: {} as import("../../../src/frontend/node_modules/vue/dist/vue.js").Component } };
  runInNewContext(compiled.outputText, {
    module,
    exports: module.exports,
    URLSearchParams,
    console,
    ...vue,
    __viteGlob: () => ({}),
    useNuxtApp: () => ({ $t: (key: string) => key, $locale: "de-DE" }),
    useSectorPresentation: () => ({ sectorLabel: (sector?: { title: string }) => sector?.title ?? "Unassigned" }),
    useRuntimeConfig: () => ({ public: { clientDirectusUrl: "https://cms.example.org" } }),
    require: (id: string) => {
      const logging = loggingModule(id);
      if (logging && !(id in dependencies)) return logging;
      if (id === "vue") return dependencies.vue ?? vue;
      if (id === "~/utils/buttonIcons") return { prepareButtonIcons };
      if (id === "~/shared/webImage") return { cmsImageUrl, webImageUrl };
      if (id === "~/shared/publicRoutes") return { PUBLIC_NUXT_ROUTES };
      if (id === "#components") return { NuxtLink: "NuxtLink" };
      assert.ok(id in dependencies, `Unexpected import ${id}`);
      return dependencies[id];
    },
    ...globals,
  });
  return module.exports.default;
}
async function render(
  name: string,
  props: Record<string, unknown>,
  globals: Record<string, unknown> = {},
  dependencies: Record<string, unknown> = {},
  components: Record<string, import("../../../src/frontend/node_modules/vue/dist/vue.js").Component> = {},
) {
  const app = vue.createSSRApp(load(name, globals, dependencies), props);
  app.component(
    "NuxtLink",
    vue.defineComponent({
      setup(_props, { slots }) {
        return () => vue.h("a", {}, slots.default?.());
      },
    }),
  );
  app.component(
    "SmartImg",
    vue.defineComponent({
      setup() {
        return () => vue.h("img");
      },
    }),
  );
  for (const [componentName, component] of Object.entries(components)) app.component(componentName, component);
  app.config.globalProperties.$t = globals.$t ?? ((key: string) => key);
  app.directive("blokkli-editable", { getSSRProps: () => ({}) });
  return ssr.renderToString(app);
}

test("job cards pair hours with type-appropriate compensation and omit empty separators", async () => {
  const base = {
    slug: "climate-role",
    role_title: "Climate role",
    type: "full_time",
    start_date: null,
    end_date: null,
    organisation: null,
    salary: null,
    hourly_wage: null,
    weekly_hours: " 32–40h ",
  };
  const logo = vue.defineComponent({ render: () => null });
  async function card(overrides: Record<string, unknown>) {
    return render(
      "JobOfferCard.vue",
      { job: { ...base, ...overrides }, typeLabel: () => "Role type", flexibleDateLabel: "Flexible start" },
      {},
      { "~/shared/jobCompensation": { jobCompensation } },
      { OrganisationLogo: logo },
    );
  }
  const salary = await card({ salary: " 4.500 € / Monat ", hourly_wage: "18 €/h" });
  assert.match(salary, /32–40h[\s\S]*?·[\s\S]*?4\.500 € \/ Monat/);
  assert.doesNotMatch(salary, /18 €\/h/);
  const student = await card({ type: "working_student", salary: "900 €", hourly_wage: " 18 €/h " });
  assert.match(student, /32–40h[\s\S]*?18 €\/h/);
  assert.doesNotMatch(student, /900 €/);
  const payOnly = await card({ weekly_hours: " ", salary: "Negotiable" });
  assert.match(payOnly, /Negotiable/);
  assert.doesNotMatch(payOnly, /·/);
  for (const overrides of [
    { salary: " ", hourly_wage: " " },
    { type: "volunteer", salary: "900 €", hourly_wage: "18 €/h" },
  ]) {
    const html = await card(overrides);
    assert.match(html, /32–40h/);
    assert.doesNotMatch(html, /·|900 €|18 €\/h/);
  }
  assert.match(await card({ salary: '<script>alert("pay")</script>' }), /&lt;script&gt;/);
});

test("measure rating bars count numeric and string ratings, not-applicable and unrated published municipalities", async () => {
  for (const stringify of [false, true]) {
    const municipality = { id: "city", name: "Public city", slug: "city", status: "published" };
    const ratings = [1, 0.75, 0.5, 0.25, 0].map((rating) => ({
      rating: stringify ? String(rating) : rating,
      applicable: true,
      localteam_id: { municipality_id: [municipality] },
    }));
    const html = await render("MeasureRatingChart.vue", {
      measureIdStr: "EN-1",
      catalogVersionName: "v1.0",
      ratings: [
        ...ratings,
        { rating: null, applicable: false, localteam_id: { municipality_id: [municipality] } },
        { rating: null, applicable: true, localteam_id: { municipality_id: [municipality] } },
        {
          rating: 1,
          applicable: true,
          localteam_id: { municipality_id: [{ ...municipality, status: "draft" }] },
        },
      ],
    });
    assert.equal((html.match(/<button\b/g) ?? []).length, 7);
    assert.doesNotMatch(html, /<button[^>]*\bdisabled/);
    assert.match(html, /7 Kommunen haben/);
  }
});

test("measure history distinguishes zero, N/A, unrated and absent catalogue entries", () => {
  const rating = (team: string, value: string | null, applicable = true) => ({
    rating: value,
    applicable,
    localteam_id: {
      id: team,
      municipality_id: [{ id: team, name: team, slug: team, status: "published", scores: [] }],
    },
  });
  const left = MeasureComparisonSchema.parse({
    ratings: [rating("b", "0"), rating("b", "0.5"), rating("c", null, false), rating("d", null)],
    unratedMunicipalities: [{ localteam_id: "a", name: "a", slug: "a" }],
  });
  const right = MeasureComparisonSchema.parse({ ratings: [rating("b", "0.75"), rating("e", "1")] });
  const rows = measureHistoryRows(left, right);
  assert.deepEqual(
    rows.map(({ key, leftRating, rightRating }) => [key, leftRating, rightRating]),
    [
      ["a", "unrated", null],
      ["b", "0", "0.75"],
      ["c", "na", null],
      ["d", "unrated", null],
      ["e", null, "1"],
    ],
  );
});

test("measure history keeps the selected version and its nearest neighbour in catalogue order", () => {
  const versions = ["v10.0", "beta", "v2.0", "v1.0"].map((id) => ({
    id,
    measure_id: id,
    catalog_version: { id, name: id },
  }));
  const pair = (selected: string) => historyVersions(versions, selected).map(({ id }) => id);
  assert.deepEqual(pair("v10.0"), ["v2.0", "v10.0"]);
  assert.deepEqual(pair("v2.0"), ["v1.0", "v2.0"]);
  assert.deepEqual(pair("v1.0"), ["beta", "v1.0"]);
  assert.deepEqual(pair("beta"), ["beta", "v1.0"]);
  assert.deepEqual(pair("missing"), []);
});

test("measure history reuses the active comparison and ignores a late previous response", async () => {
  const version = (id: string, name: string) => ({ id, measure_id: id, catalog_version: { id: name, name } });
  const props = vue.reactive({
    measureVersions: [version("old-current", "v1.0"), version("old-beta", "beta")],
    current: { measureId: "old-current", ratings: [] },
  });
  const requests: { path: string; query: { measureId: string; view: string }; signal: AbortSignal }[] = [];
  let finishPrevious!: () => void;
  const previous = new Promise<void>((resolve) => {
    finishPrevious = resolve;
  });
  const rendered: string[] = [];
  const component = load(
    "MeasureRatingSankey.vue",
    {
      AbortController,
      AbortSignal,
      useRouter: () => ({}),
      useContentFetch:
        () => (path: string, options: { query: { measureId: string; view: string }; signal: AbortSignal }) => {
          requests.push({ path, ...options });
          return previous.then(() => ({ measureId: "old-beta", ratings: [] }));
        },
    },
    {
      "~/shared/measureHistory": {
        historyVersions,
        measureHistoryRows: (left?: { measureId: string }) => {
          if (left) rendered.push(left.measureId);
          return [];
        },
      },
    },
  ) as { setup: (props: unknown, context: { expose: () => void }) => unknown };
  const scope = vue.effectScope();
  try {
    scope.run(() => component.setup(props, { expose() {} }));
    assert.equal(requests.length, 1);
    assert.equal(requests[0]?.path, "/api/public/measure-ratings");
    assert.equal(requests[0]?.query.measureId, "old-beta");
    assert.equal(requests[0]?.query.view, "history");
    props.measureVersions = [version("new-current", "v1.0")];
    props.current = { measureId: "new-current", ratings: [] };
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(requests.length, 1, "A single version needs no extra requests");
    assert.equal(requests[0]?.signal.aborted, true);
    assert.deepEqual(rendered, ["new-current"]);
    finishPrevious();
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.deepEqual(rendered, ["new-current"]);
  } finally {
    scope.stop();
  }
});

test("CMS containers honor explicit zero padding instead of falling back to medium gutters", async () => {
  const html = await render(
    "Blokkli/Container/index.vue",
    { blocks: [] },
    {
      defineBlokkli: (definition: { options: Record<string, { default: unknown }> }) => ({
        uuid: "unpadded-container",
        options: vue.ref({
          ...Object.fromEntries(Object.entries(definition.options).map(([key, option]) => [key, option.default])),
          padding: "none",
        }),
      }),
    },
    { "~/utils/blokkliLinks": { getBlokkliBlockId } },
  );
  assert.match(html, /data-padding="none"/);
  assert.doesNotMatch(html, /\bp[xy]-[1-9]/);
});

test("persisted editor button outline variants keep their border and contrast after utility migration", async () => {
  for (const variant of ["outline", "filled"]) {
    const html = await render(
      "Blokkli/Button/index.vue",
      { label: "Existing button" },
      {
        defineBlokkli: (definition: { options: Record<string, { default: unknown }> }) => ({
          uuid: "existing-button",
          options: vue.ref({
            ...Object.fromEntries(Object.entries(definition.options).map(([key, option]) => [key, option.default])),
            variant,
          }),
        }),
      },
      {
        vue: { ...vue, resolveComponent: () => "a" },
        "@iconify/vue": { Icon: vue.defineComponent(() => () => vue.h("span")) },
        "~/utils/blokkliLinks": { resolveBlokkliInternalLink },
      },
    );
    assert.match(html, /Existing button/);
    if (variant === "outline") {
      assert.match(html, /border-2 border-ff-green/);
      assert.match(html, /text-ff-green hover:text-white/);
    } else {
      assert.match(html, /class="[^"]*\bbg-ff-green\b/);
      assert.doesNotMatch(html, /border-2 border-ff-green/);
    }
  }
});

test("donation iframe SSR has no raw-text child markup and keeps the visible fallback link outside the frame", async () => {
  const html = await render(
    "BetterplaceDonationWidget.vue",
    {},
    {},
    {
      "~/shared/donation": { BETTERPLACE_PROJECT_URL, getBetterplaceWidgetUrl },
    },
  );
  const { parseDocument, DomUtils } = frontend(
    "htmlparser2",
  ) as typeof import("../../../src/frontend/node_modules/htmlparser2/dist/index.js");
  const dom = parseDocument(html);
  const frame = DomUtils.getElementsByTagName("iframe", dom.children, true)[0];
  assert.ok(frame);
  assert.equal(
    DomUtils.textContent(frame),
    "",
    "HTML parses iframe children as raw text, which cannot hydrate a Vue anchor child",
  );
  assert.equal(frame.attribs.src, getBetterplaceWidgetUrl("de-DE"));
  const paragraph = DomUtils.getElementsByTagName("p", dom.children, true)[0];
  assert.ok(paragraph);
  const fallback = DomUtils.getElementsByTagName("a", paragraph.children, true)[0];
  assert.equal(fallback?.attribs.href, BETTERPLACE_PROJECT_URL);
  assert.equal(fallback?.attribs.rel, "noopener noreferrer");
});

test("published absolute HTTP links remain valid while executable and credential-bearing URLs are rejected", () => {
  const ranking = "https://www.stadt-land-klima.de/municipalities?v=v1.0&view=map";
  assert.equal(resolveBlokkliInternalLink(ranking), ranking);
  assert.equal(resolveBlokkliInternalLink("measures"), "/measures");
  assert.equal(resolveBlokkliInternalLink("#section"), "#section");
  assert.equal(resolveBlokkliInternalLink("?v=v1.0"), "?v=v1.0");
  for (const unsafe of [
    "javascript:alert(1)",
    "data:text/html,unsafe",
    "https://user:password@example.org",
    "http://",
  ]) {
    assert.equal(resolveBlokkliInternalLink(unsafe), "#");
  }
});

test("every maintained SFC parses and every component script uses TypeScript", () => {
  let count = 0;
  for (const entry of readdirSync(componentRoot, { recursive: true, encoding: "utf8" })) {
    if (!entry.endsWith(".vue")) continue;
    const { descriptor, errors } = compiler.parse(readFileSync(new URL(entry, componentRoot), "utf8"));
    assert.deepEqual(errors, [], entry);
    for (const script of [descriptor.script, descriptor.scriptSetup])
      if (script) assert.equal(script.lang, "ts", entry);
    count++;
  }
  assert.ok(count > 0, "Component discovery must include maintained SFCs");
});

test("progress layout validator returns booleans and preserves runtime defaults", () => {
  const component = load("ProgressBar.vue") as {
    props: {
      layout: { validator: (value: string) => boolean; default: string };
      showScaleMaximum: { default: boolean };
    };
  };
  for (const value of ["default", "compact"]) assert.equal(component.props.layout.validator(value), true);
  assert.equal(component.props.layout.validator("invalid"), false);
  assert.equal(component.props.layout.default, "default");
  assert.equal(component.props.showScaleMaximum.default, true);
});

test("boolean filter emits exactly the inverse model value on click", () => {
  const component = load("FilterBadgeBoolean.vue") as {
    setup: (
      props: unknown,
      context: { emit: (event: string, value: boolean) => void },
    ) => () => { props: { onClick: () => void } };
  };
  for (const modelValue of [false, true]) {
    const events: unknown[] = [];
    const render = component.setup(
      { label: "Filter", modelValue },
      { emit: (event, value) => events.push([event, value]) },
    );
    render().props.onClick();
    assert.deepEqual(events, [["update:modelValue", !modelValue]]);
  }
});

test("smart images retain raster transforms, SVG behavior, cookie preview scoping and empty state", async () => {
  const deps = { "~/shared/successProjectTour": { TOUR_REPORT_MEDIA: Symbol("report") } };
  const raster = await render("SmartImg.vue", { assetId: "photo", width: 640, height: 480 }, {}, deps);
  assert.match(raster, /assets\/photo\?width=640&amp;height=480&amp;fit=cover&amp;format=webp&amp;quality=80/);
  assert.doesNotMatch(raster, /srcset|withoutEnlargement/);
  const svg = await render("SmartImg.vue", { assetId: "logo", width: 640, isRaster: false }, {}, deps);
  assert.match(svg, /src="https:\/\/cms.example.org\/assets\/logo"/);
  assert.doesNotMatch(svg, /srcset|[?&](?:fit|width|format)=/);
  const report = await render(
    "SmartImg.vue",
    { assetId: "private", assetBaseUrl: "/api/tour-media", editorPreview: true },
    {},
    deps,
  );
  assert.match(report, /api\/editor\/cms\/assets\/private/);
  assert.match(report, /width=1200&amp;fit=cover&amp;format=webp/);
  assert.doesNotMatch(report, /access_token|limited|withoutEnlargement|cms\.example/);
  const tour = await render(
    "SmartImg.vue",
    { assetId: "private", assetBaseUrl: "/api/tour-media", width: 900 },
    {},
    deps,
  );
  assert.match(tour, /\/api\/tour-media\/private\?width=480&amp;fit=cover 480w/);
  assert.doesNotMatch(tour, /cms\.example|format=|quality=|withoutEnlargement/);
  const group = await render(
    "SmartImg.vue",
    { assetId: "group", assetBaseUrl: "/api/public/local-group-logos", width: 88 },
    {},
    deps,
  );
  assert.match(group, /src="\/api\/public\/local-group-logos\/group"/);
  assert.doesNotMatch(await render("SmartImg.vue", {}, {}, deps), /<img/);
});

test("public photos offer bounded WebP candidates at the displayed size with no untransformed fallback", async () => {
  const deps = { "~/shared/successProjectTour": { TOUR_REPORT_MEDIA: Symbol("report") } };
  const photo = await render("SmartImg.vue", { assetId: "photo", width: 960, sizes: "33vw", priority: true }, {}, deps);
  assert.match(photo, /sizes="33vw"/);
  assert.match(photo, /fetchpriority="high"/);
  const urls = photo.replaceAll("&amp;", "&");
  const src = cmsImageUrl("https://cms.example.org/", "photo", 960);
  assert.ok(urls.includes('src="' + src + '"'));
  const candidates = /srcset="([^"]+)"/.exec(urls)?.[1]?.split(", ");
  assert.deepEqual(
    candidates,
    [480, 768, 960].map(
      (width) =>
        "https://cms.example.org/assets/photo?width=" +
        width +
        "&fit=cover&format=webp&quality=80&withoutEnlargement=true " +
        width +
        "w",
    ),
  );
  const fallback = await render("SmartImg.vue", { assetId: "unsized" }, {}, deps);
  assert.match(fallback, /src="https:\/\/cms.example.org\/assets\/unsized\?width=1200&amp;/);
  assert.match(fallback, /sizes="100vw"/);
});

test("CMS content and data covers resize local images without changing links, authored crops or foreign URLs", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const base = "https://cms.example.org";
  const local = `${base}/assets/${id}`;
  const foreign = `https://outside.example.org/assets/${id}`;
  const html = legacyCmsHtml(
    `<a href="${local}"><img src="/backend/assets/${id}"></a><img src="${local}?width=90"><img src="${foreign}">`,
    base,
  );
  assert.ok(html.includes(`href="${local}"`));
  assert.ok(html.includes(`src="${local}?width=1200&amp;fit=cover&amp;format=webp`));
  assert.ok(html.includes(`src="${local}?width=90"`));
  assert.ok(html.includes(`src="${foreign}"`));
  const collection = { id, title: {}, description: {}, sector: null };
  assert.equal(
    collectionCoverImage({ ...collection, cover_image: { type: "slk_backend_asset", asset_uuid: id } }, base).url,
    cmsImageUrl(base, id, 960),
  );
  assert.equal(collectionCoverImage({ ...collection, cover_image: { type: "url", url: foreign } }, base).url, foreign);
});

test("search accepts actual textual metadata and rejects malformed result shapes", () => {
  const result = ContentResponseSchema.parse({
    hits: [{ id: "m", type: "measure", title: "Measure", url: "/measures/m", meta: "energy" }],
  });
  assert.equal(result.hits[0].meta, "energy");
  assert.equal(ContentResponseSchema.safeParse({ hits: [{ meta: { unexpected: true } }] }).success, false);
});

test("geometry parsing accepts API variants and rejects malformed/nonfinite coordinates", () => {
  for (const input of [
    [10, 51],
    { lat: 51, lon: 10 },
    { latitude: 51, longitude: 10 },
    { type: "Point", coordinates: [10, 51] },
    '{"coordinates":[10,51]}',
  ])
    assert.deepEqual(parseGeoCenter(input), { lat: 51, lon: 10 });
  for (const input of [null, "bad", [NaN, 51], [10, Infinity], { lat: "51", lon: 10 }])
    assert.equal(parseGeoCenter(input), null);
  assert.ok(
    parseGeoData({
      type: "Polygon",
      coordinates: [
        [
          [0, 0],
          [1, 1],
          [0, 0],
        ],
      ],
    }),
  );
  assert.equal(parseGeoData({ type: "Polygon", coordinates: [[[Infinity, 0]]] }), null);
});

test("treemap callback payloads and request errors narrow unknown values safely", () => {
  assert.deepEqual(treemapDatum({ _data: { sectorName: "Energy", children: [] } }), {
    sectorName: "Energy",
    children: [],
  });
  for (const value of [null, {}, { _data: { children: [null] } }])
    assert.deepEqual(treemapDatum(value), { children: [] });
  assert.equal(requestErrorMessage({ data: { message: "Known error" } }, "Fallback"), "Known error");
  for (const error of [null, "failure", { data: { message: { secret: true } } }, { data: [] }])
    assert.equal(requestErrorMessage(error, "Fallback"), "Fallback");
  assert.deepEqual(requestErrorData(null), {});
});

test("named and inline Vega data reach the specification and preserve unrelated datasets", () => {
  const rows = [{ value: 3 }];
  const spec = cloneVisualization({ data: { name: "source" }, datasets: { other: [{ value: 1 }] } });
  attachVisualizationData(spec, rows);
  assert.deepEqual(spec.datasets, { source: rows, other: [{ value: 1 }] });
  const inline = cloneVisualization({ data: { url: "/old" } });
  attachVisualizationData(inline, rows);
  assert.deepEqual(inline.data, { values: rows });
  const geometry = { type: "FeatureCollection", features: [] };
  attachVisualizationData(inline, geometry);
  assert.deepEqual(inline.data, { values: geometry });
});

test("captcha state events accept only string payloads and ignore malformed details", () => {
  assert.deepEqual(captchaEventData({ detail: { state: "verified", payload: "proof" } } as unknown as Event), {
    state: "verified",
    payload: "proof",
  });
  assert.deepEqual(captchaEventData({ detail: { state: "verified", payload: { secret: true } } } as unknown as Event), {
    state: "verified",
  });
  assert.deepEqual(captchaEventData({ detail: null } as unknown as Event), {});
});

test("project cards render both asset IDs and expanded organisation logos as actual asset URLs", async () => {
  const components = {
    OrganisationLogo: load(
      "OrganisationLogo.vue",
      {},
      {
        "~/shared/utils": { isRaster },
        "~/assets/images/LocalZero-logo-small-dark.png": "localzero-dark.png",
      },
    ),
    SmartImg: load(
      "SmartImg.vue",
      {},
      {
        "~/shared/successProjectTour": { TOUR_REPORT_MEDIA: Symbol("tour-report-media") },
      },
    ),
  };
  const dependencies = {
    "~/shared/utils": { buildLocationString: () => "" },
    "~/shared/projectDate": { formatProjectDate: () => "" },
  };
  for (const logo of ["logo-id", { id: "logo-id", type: "image/svg+xml" }]) {
    const html = await render(
      "ProjectCard.vue",
      { title: "Project", organisation: { name: "Partner", logo, logo_dark: "dark-logo-id" } },
      {},
      dependencies,
      components,
    );
    if (typeof logo === "string") assert.match(html, /src="https:\/\/cms.example.org\/assets\/logo-id\?width=\d+&amp;/);
    else assert.match(html, /src="https:\/\/cms.example.org\/assets\/logo-id"/);
    assert.match(html, /src="https:\/\/cms.example.org\/assets\/dark-logo-id\?width=\d+&amp;/);
    assert.doesNotMatch(html, /object Object/);
  }
});

test("visualization cloning retains native step widths, multiline titles and opaque Vega expressions", () => {
  const input = {
    width: { step: 18 },
    title: ["First", "Second"],
    mark: "bar",
    encoding: { x: { field: "category" } },
    custom: { expression: "datum.value" },
  };
  const copy = cloneVisualization(input);
  assert.deepEqual(copy, input);
  assert.notEqual(copy, input);
  assert.equal(typeof input.width.step, "number");
  assert.throws(() => cloneVisualization([]));
});

test("each treemap registers its own scales and native grouped/leaf payloads retain measure identities", () => {
  const native = frontend("chart.js") as typeof import("../../../src/frontend/node_modules/chart.js/dist/types.js");
  const treemap = frontend(
    "chartjs-chart-treemap",
  ) as typeof import("../../../src/frontend/node_modules/chartjs-chart-treemap/dist/index.esm.js");
  const components = [
    ["MeasuresTreemap.vue", { measures: [], onNavigate: null }],
    ["MunicipalityTreeMap.vue", { ratingsBySector: {}, nameMunicipality: "Test" }],
  ] as const;
  for (const [name, props] of components) {
    native.Chart.unregister(native.LinearScale);
    const component = load(
      name,
      {},
      {
        vue: { ...vue, onMounted() {}, onBeforeUnmount() {} },
        "chart.js": native,
        "chartjs-chart-treemap": treemap,
        "~/shared/treemap": { treemapDatum },
      },
    ) as { setup: (props: unknown, context: { expose: () => void }) => unknown };
    component.setup(props, { expose() {} });
    assert.doesNotThrow(() => native.Chart.registry.getScale("linear"), `${name}: standalone scale registration`);
    const canvas = { width: 600, height: 400, getContext: () => context };
    const context = new Proxy(
      { canvas, measureText: (text: unknown) => ({ width: String(text).length * 6 }) },
      {
        get(target, key) {
          return key in target ? (Reflect.get(target, key) as unknown) : () => {};
        },
      },
    );
    const rows = ["One", "Two"].map((measure_name, i) => ({
      sector: "energy",
      sectorName: "Energy",
      measure_id: `EN_0${i + 1}`,
      measure_name,
      value: i + 1,
    }));
    // The NodeNext harness loads the CJS entry; the frontend gate checks the ESM plugin's augmented config types.
    const chart = Reflect.construct(native.Chart, [
      canvas,
      {
        type: "treemap",
        data: { datasets: [{ data: [], tree: rows, key: "value", groups: ["sectorName", "measure_name"] }] },
        options: { responsive: false, animation: false, plugins: { legend: { display: false } } },
        platform: native.BasicPlatform,
      },
    ]) as InstanceType<typeof native.Chart>;
    try {
      const points = chart.data.datasets[0].data;
      assert.ok(Array.isArray(points));
      assert.equal(points.length, 3);
      for (const point of points)
        assert.ok(treemapDatum(point).children.every((child) => child.measure_id && child.measure_name));
      assert.equal(treemapDatum(points[0]).children.length, 2);
    } finally {
      chart.destroy();
    }
  }
  native.Chart.unregister(native.LinearScale, treemap.TreemapController, treemap.TreemapElement);
});

test("CanonicalButton forwards a typed native click exactly once with disabled and link attributes intact", () => {
  let clicks = 0;
  const event = { type: "click" } as MouseEvent;
  const component = load(
    "CanonicalButton.vue",
    {},
    {
      vue: { ...vue, useAttrs: () => ({ "data-test": "action" }) },
      "@iconify/vue": { Icon: {} },
    },
  ) as {
    setup: (
      props: unknown,
      context: unknown,
    ) => (context: unknown, cache: unknown[]) => { props: Record<string, unknown> };
  };
  const props = {
    label: "Action",
    disabled: true,
    href: "https://example.org",
    external: true,
    busy: true,
    onClick: (received: MouseEvent) => {
      assert.equal(received, event);
      clicks++;
    },
  };
  const vnode = component.setup(props, {})(props, []);
  assert.equal(vnode.props.disabled, true);
  assert.equal(vnode.props["aria-busy"], true);
  assert.equal(vnode.props.href, "https://example.org");
  assert.equal(vnode.props.rel, "noopener noreferrer");
  assert.equal(vnode.props["data-test"], "action");
  (vnode.props.onClick as (event: MouseEvent) => void)(event);
  assert.equal(clicks, 1);
});

test("CanonicalButton routes plain public landing links on interaction and preserves native link semantics", () => {
  const component = load(
    "CanonicalButton.vue",
    {},
    {
      vue: { ...vue, useAttrs: () => ({}) },
      "@iconify/vue": { Icon: {} },
    },
  ) as {
    setup: (
      props: unknown,
      context: unknown,
    ) => (context: unknown, cache: unknown[]) => { type: string; props: Record<string, unknown> };
  };
  const button = (href: string, extra = {}) => {
    const props = { label: "Action", href, ...extra };
    return component.setup(props, {})(props, []);
  };
  const link = button("/job-market");
  assert.equal(link.type, "NuxtLink");
  assert.equal(link.props.to, "/job-market");
  assert.equal(link.props.prefetchOn, "interaction");
  assert.equal(button("/jobs", { onClick() {} }).type, "a");
  assert.equal(button("/jobs", { external: true }).type, "a");
  for (const href of ["/backend", "//example.org", "/contact?title=Test", "/stats#section", "#section", "/api/file"]) {
    assert.equal(button(href).type, "a");
    assert.equal(button(href).props.href, href);
  }
});

test("translation legal note is a small non-German footer component with no content alert", async () => {
  for (const locale of ["de-DE", "en-GB", "it-IT"]) {
    const html = await render("TranslationLegalNote.vue", {}, { useNuxtApp: () => ({ $locale: locale }) });
    if (locale === "de-DE") assert.doesNotMatch(html, /data-translation-legal-note/);
    else {
      assert.match(html, /data-translation-legal-note/);
      assert.match(html, /text-xs/);
      assert.doesNotMatch(html, /alert|role="alert"/);
    }
  }
  for (const name of ["TheFooterDesktop.vue", "TheFooterMobile.vue"]) {
    const source = readFileSync(new URL(name, componentRoot), "utf8");
    assert.match(source, /<TranslationLegalNote\s*\/>[\s\S]*?<\/footer>/);
  }
  assert.doesNotMatch(
    readFileSync(new URL("../../../src/frontend/layouts/default.vue", import.meta.url), "utf8"),
    /translation.machine_notice|showMachineTranslationNotice/,
  );
});

test("multiple municipality search fields have unique labels and dropdown ownership", async () => {
  const component = load(
    "AdministrativeAreaSearchBar.vue",
    {},
    {
      "~/shared/areaSearchPresentation": { olderAreaRatingLabel },
      "#components": { NuxtLink: vue.defineComponent({ render: () => vue.h("a") }) },
      "vue-router": { useRoute: () => ({}), useRouter: () => ({ push: () => {} }) },
      "~/composables/getCatalogVersion": { getCatalogVersion: async () => ({ id: "current", name: "current" }) },
      "~/composables/useAreaSearch": {
        useAreaSearch: () => ({
          results: vue.ref([]),
          isLoading: vue.ref(false),
          search: () => {},
          clear: () => {},
        }),
      },
    },
  );
  const app = vue.createSSRApp({ render: () => vue.h("main", [vue.h(component), vue.h(component)]) });
  app.config.globalProperties.$t = (key: string) => key;
  const html = await ssr.renderToString(app);
  const inputs = [...html.matchAll(/<input[^>]+id="([^"]+)"[^>]+aria-controls="([^"]+)"/g)];
  assert.equal(inputs.length, 2);
  assert.equal(new Set(inputs.flatMap((match) => [match[1], match[2]])).size, 4);
  for (const match of inputs) assert(html.includes(`for="${match[1]}"`));
  assert.equal((html.match(/class="slk-area-search-tab /g) ?? []).length, 4);
});

function legacyButtonDependencies() {
  return {
    htmlparser2: frontend("htmlparser2"),
    "~/components/CanonicalButton.vue": load(
      "CanonicalButton.vue",
      {},
      { "@iconify/vue": { Icon: vue.defineComponent({ render: () => vue.h("svg", { "aria-hidden": "true" }) }) } },
    ),
    "~/utils/legacyImageButtons": { legacyImageButton },
    "~/utils/sanitizeHtml": { sanitizeHtml },
  };
}

test("legacy image buttons render actual canonical buttons with DE/EN/IT labels and preserve their destinations", async () => {
  const source =
    '<table><tr><td><a id="join" href="/mitmachen" aria-label="German artwork" style="background-color: red"><img src="https://www.stadt-land-klima.de/backend/assets/6e20397d-50b3-46fe-be6e-4fa425c65eb5?width=270" alt="German artwork"></a></td></tr></table>';
  const expected = {
    "de-DE": "Klimachecker:in werden",
    "en-GB": "Become a climate checker",
    "it-IT": "Diventa un controllore del clima",
  };
  for (const [locale, label] of Object.entries(expected)) {
    const t = (key: string) => {
      const entry = parseYaml(
        readFileSync(
          new URL(`../../../src/directus/translations/${locale}/${key}.${locale}.yaml`, import.meta.url),
          "utf8",
        ),
      ) as { value: string };
      return entry.value;
    };
    const html = await render(
      "CmsHtml.vue",
      { html: legacyCmsHtml(source, "https://cms.example.org") },
      { useNuxtApp: () => ({ $t: t }) },
      legacyButtonDependencies(),
    );
    assert.ok(html.includes(label));
    assert.match(html, /canonical-button/);
    assert.match(html, /whitespace-normal/);
    assert.match(html, /href="\/mitmachen"/);
    assert.match(html, /id="join"/);
    assert.match(html, /<table><tbody><tr>/);
    assert.doesNotMatch(html, /German artwork|6e20397d|background-color: ?red/);
    assert.equal((html.match(/<a\b/g) ?? []).length, 1);
  }
});

test("legacy image replacement is limited to known local image-only links and retains HTML sanitization", async () => {
  const known = "6e20397d-50b3-46fe-be6e-4fa425c65eb5";
  const ordinary =
    '<a href="/photo"><img src="https://cms.example.org/assets/11111111-1111-1111-1111-111111111111" alt="Photo"></a>';
  const foreign = `<a href="/foreign"><img src="https://foreign.example.org/assets/${known}" alt="Foreign image"></a>`;
  const withCaption = `<a href="/caption"><img src="https://cms.example.org/assets/${known}" alt="Authored">Keep this caption</a>`;
  const html = await render(
    "CmsHtml.vue",
    {
      html:
        ordinary +
        foreign +
        withCaption +
        '<script>privateCanary()</script><img src="javascript:evil()" onerror="privateCanary()">',
    },
    {},
    legacyButtonDependencies(),
  );
  assert.doesNotMatch(html, /canonical-button|privateCanary|javascript:|onerror/);
  for (const text of ["Photo", "Foreign image", "Keep this caption"]) assert.ok(html.includes(text));
});

test("localized legacy contact buttons retain authored external links and safe new-tab behavior", async () => {
  const html = await render(
    "CmsHtml.vue",
    {
      html: '<a href="https://forms.example.org/custom" target="_blank"><img src="https://cms.example.org/assets/5c615caa-8411-463b-8181-49e114025b50" alt="Old contact artwork"></a><p>Keep <strong>authored prose</strong> &amp; links.</p>',
    },
    { useNuxtApp: () => ({ $t: () => "Contact form" }) },
    legacyButtonDependencies(),
  );
  assert.match(html, /canonical-button/);
  assert.match(html, /href="https:\/\/forms.example.org\/custom"/);
  assert.match(html, /target="_blank"/);
  assert.match(html, /rel="noopener noreferrer"/);
  assert.match(html, /Keep <strong>authored prose<\/strong> &amp; links\./);
});

test("collection chart axes preprocessing retains visible axes without mutating the source", () => {
  const input = {
    usermeta: {
      barLabels: [
        {
          barName: "bars_marks",
          textName: "labels_marks",
          orientation: "horizontal",
          labelField: "name",
          valueField: "value",
          font: "Inter",
          fontSize: 12,
          padding: 4,
        },
      ],
    },
    encoding: {
      y: { type: "nominal", field: "name" },
      x: { type: "quantitative", field: "value", axis: { labels: false, ticks: false } },
    },
    layer: [
      { name: "bars", mark: { type: "bar" } },
      { name: "labels", mark: { type: "text" } },
    ],
  };
  const result = withCollectionBarAxes(input);
  assert.deepEqual(result.layer, [
    {
      name: "bars",
      mark: { type: "bar" },
      encoding: { ...input.encoding, x: { ...input.encoding.x, axis: { labels: true, ticks: true } } },
    },
  ]);
  assert.deepEqual(result.usermeta, { barLabels: [] });
  assert.equal(input.layer.length, 2);
  assert.equal(input.encoding.x.axis.labels, false);
});

test("municipality facts show the CMS teaser with escaped credits and preserve legacy breaks without enabling HTML", async () => {
  const facts = (image: string | null, credits = "Photo <Credit>") =>
    render(
      "DetailMunicipalityQuickInfoDesktop.vue",
      {
        municipality: {
          image,
          image_credits: credits,
          description: "First<br><br />Second\nThird<script>alert(1)</script>",
        },
      },
      {},
      {
        ...Object.fromEntries(
          readdirSync(new URL("../assets/icons/", componentRoot)).map((file) => ["assets/icons/" + file, file]),
        ),
        "~/assets/images/major-city-dark.svg?raw": "",
        "~/assets/images/minor-city-dark.svg?raw": "",
        "markdown-it": frontend("markdown-it"),
        "sanitize-html": frontend("sanitize-html"),
        "~/utils/dataAttribution": { imageCreditParts },
        "~/shared/utils": {},
        "~/shared/svg-logic": {},
      },
      { GermanyMapIndicator: vue.defineComponent({ render: () => null }) },
    );
  const html = await facts("picture");
  assert.match(html, /cms\.example\.org\/assets\/picture\?width=800.*format=webp/);
  assert.match(html, /Photo &lt;Credit&gt;/);
  assert.match(html, /<figcaption[^>]*tabindex="0"/);
  assert.match(html, /First<\/p>\s*<p>Second<br\s*\/?>(?:\s*)Third/);
  assert.doesNotMatch(html, /<script>/);
  assert.doesNotMatch(await facts(null), /<figure|Photo/);
  assert.doesNotMatch(await facts("picture", " "), /<figcaption/);

  const linked = await facts(
    "picture",
    "Rufus46 · https://commons.wikimedia.org/?curid=115932124 · CC BY-SA 4.0 · https://creativecommons.org/licenses/by-sa/4.0 · Bildausschnitt",
  );
  assert.match(linked, /<a href="https:\/\/commons\.wikimedia\.org\/\?curid=115932124"[^>]*>Rufus46<\/a>/);
  assert.match(linked, /<a href="https:\/\/creativecommons\.org\/licenses\/by-sa\/4\.0"[^>]*>CC BY-SA 4\.0<\/a>/);
  assert.match(linked, /Bildausschnitt/);
  assert.doesNotMatch(linked, />https?:/);
  const unsafe = await facts("picture", "Photo · javascript:alert(1) · License · https://user:pass@example.org/");
  assert.doesNotMatch(unsafe, /<a /);
});

test("missing product strips name the area and prefill a localized report without copying the page query", async () => {
  const createTranslator = frontend("./shared/createTranslator.ts").default;
  for (const locale of ["de-DE", "en-GB", "it-IT"]) {
    const messages = new Map<string, string>();
    for (const field of ["unavailable", "prompt", "report", "subject", "content"]) {
      const key = "data.missing." + field;
      const path = new URL(`../../../src/directus/translations/${locale}/${key}.${locale}.yaml`, import.meta.url);
      const entry = parseYaml(readFileSync(path, "utf8")) as { key: string; value: string };
      messages.set(entry.key, entry.value);
    }
    const { t } = createTranslator(messages);
    for (const section of [true, false]) {
      const path = section ? "/data/berlin" : "/data/berlin/transport";
      const html = await render(
        "DataProductUnavailable.vue",
        {
          collectionId: "transport",
          collection: { title: { name: "ÖPNV & Rad" }, description: { name: "Details" } },
          areaName: "Berlin & Umland",
          ars: "110000000000",
          section,
        },
        { useRoute: () => ({ path, fullPath: path + "?private=1" }), useNuxtApp: () => ({ $t: t }) },
        { "~/composables/useSlzLocale": { useSlzLocale: () => ({ t: (value: { name: string }) => value.name }) } },
        {
          CanonicalButton: vue.defineComponent({
            props: { href: String, label: String },
            setup: (props) => () => vue.h("a", { href: props.href }, props.label),
          }),
        },
      );
      assert.match(html, /ÖPNV &amp; Rad/);
      assert.match(html, /Details/);
      assert.match(html, /role="status"[^>]*>[^<]*Berlin &amp; Umland/);
      assert.ok(html.includes(`>${t("data.missing.report")}</a>`));
      const link = new URL(/href="([^"]+)"/.exec(html)![1]!.replaceAll("&amp;", "&"), "https://site.test");
      assert.equal(link.pathname, "/contact");
      assert.equal(link.searchParams.get("type"), "suggestion");
      const content = link.searchParams.get("content")!;
      for (const text of ["ÖPNV & Rad", "Berlin & Umland", "110000000000", section ? path + "#transport" : path])
        assert.ok(content.includes(text));
      assert.ok(link.searchParams.get("title")?.includes("ÖPNV & Rad"));
      assert.doesNotMatch(content, /private=1|:area|:measure|:ars|:url/);
    }
  }
});

test("regional detail shows the incoming and outgoing KPI next to the map and both comparison plots", async () => {
  const deps = {
    "~/shared/visualization": frontend("./shared/visualization.ts"),
    "~/utils/dataProducts": frontend("./utils/dataProducts.ts"),
    "~/composables/useSlzLocale": { useSlzLocale: () => ({ t: () => "" }) },
  };
  const plot = vue.defineComponent({
    props: { element: Object },
    setup: (props) => () => vue.h("div", props.element?.plot_id),
  });
  const journey = (elements: object[]) =>
    render(
      "JourneyStep.vue",
      {
        collection: { id: "regional-transport-score" },
        ars: "110000000000",
        baseUrl: "",
        step: { layout: "full_width", index: 0, elements },
      },
      {},
      deps,
      {
        DataProductPanel: plot,
        DataImage: plot,
        KPICard: plot,
        CollectionVegaChart: plot,
        MapLibreRenderElement: plot,
        ClientOnly: vue.defineComponent({
          setup:
            (_, { slots }) =>
            () =>
              slots.default?.(),
        }),
      },
    );
  const pair = await journey([
    {
      type: "map",
      plot_id: "map-regional-travel-times",
      maplibre_spec: { renderer: "maplibre", version: 1, sources: {}, layers: [] },
    },
    { type: "kpi", plot_id: "kpi-regional-travel-time" },
  ]);
  assert.match(pair, /kpi-regional-travel-time/);
  assert.match(pair, /map-regional-travel-times/);
  const charts = await journey([
    { type: "histogram", plot_id: "hist-regional-travel-times", vegalite_spec: { mark: "bar" } },
    { type: "altair", plot_id: "hist-regional-connections", vegalite_spec: { mark: "bar" } },
  ]);
  assert.match(charts, /hist-regional-travel-times/);
  assert.match(charts, /hist-regional-connections/);
});

test("regional KPI shows coverage, distinguishes a zero from no valid mean and uses the summary directly", async () => {
  const entry = parseYaml(
    readFileSync(
      new URL("../../../src/directus/translations/en-GB/data.regional.coverage.en-GB.yaml", import.meta.url),
      "utf8",
    ),
  );
  const { t } = frontend("./shared/createTranslator.ts").default([entry]);
  const card = (mean: number | null, valid: number) =>
    render(
      "KPICard.vue",
      {
        element: { plot_id: "kpi-regional-travel-time", field: "mean_travel_time_minutes" },
        collectionSlug: "regional-transport-score",
        ars: "110000000000",
        baseUrl: "",
        summary: {
          aggregate: {
            mean_travel_time_minutes: mean,
            valid_connection_count: valid,
            missing_connection_count: 58 - valid,
            connection_count: 58,
          },
        },
      },
      { $t: t },
      {
        "~/shared/contracts/slz": {},
        "~/shared/thresholds": frontend("./shared/thresholds.ts"),
        "~/composables/useSlzLocale": { useSlzLocale: () => ({ t: () => "" }) },
      },
      { ThresholdBar: vue.defineComponent({ render: () => null }) },
    );
  const berlin = await card(89.629391, 30);
  assert.match(berlin, /89,6/);
  assert.match(berlin, /30 of 58 connections.*missing for 28/);
  assert.match(await card(0, 1), />0<\/div>/);
  assert.match(await card(null, 0), /—/);
});

test("higher-rated examples rank by grade and normalized distance before limiting to five", () => {
  const town = (name: string, latitude: number | null) => ({
    id: name,
    name,
    slug: name,
    status: "published",
    state: "Test",
    population: 50_000,
    geolocation: latitude === null ? null : { type: "Point" as const, coordinates: [9, latitude] },
  });
  const assessment = { municipality: town("reference", 50), catalog_version: { id: "current", name: "current" } };
  const rating = (name: string, latitude: number | null, grade: number | string = 1) => ({
    rating: grade,
    applicable: true,
    localteam_id: {
      id: name,
      municipality_id: [
        { ...town(name, latitude), scores: [{ catalog_version: "current", published: true, percentage_rated: 100 }] },
      ],
    },
  });
  const candidates = [
    rating("far", 52),
    rating("unknown", null),
    rating("last", 54, 0.75),
    rating("middle", 51, "0.75"),
    rating("close", 50.05, 0.75),
    rating("near", 50.1),
  ];
  const examples = betterMeasureExamples(candidates, "0.5", assessment);
  assert.deepEqual(
    examples.map(({ municipality }) => municipality.name),
    ["near", "far", "unknown", "close", "middle"],
  );
  assert.deepEqual(
    examples.slice(0, 3).map(({ similarityScore }) => Number(similarityScore.toFixed(5))),
    [3.25, 2.70638, 2.45],
  );
  assert.deepEqual(betterMeasureExamples(candidates, 1, assessment), []);

  const hidden = rating("hidden", 50);
  hidden.localteam_id.municipality_id[0]!.scores[0]!.published = false;
  const incomplete = rating("partial", 50);
  incomplete.localteam_id.municipality_id[0]!.scores[0]!.percentage_rated = 99;
  const other = rating("other", 50);
  other.localteam_id.municipality_id[0]!.scores[0]!.catalog_version = "other";
  const draft = rating("draft", 50);
  draft.localteam_id.municipality_id[0]!.status = "draft";
  assert.deepEqual(
    betterMeasureExamples(
      [
        hidden,
        incomplete,
        other,
        draft,
        { ...rating("inapplicable", 50), applicable: false },
        rating("same", 50, 0.5),
        rating("worse", 50, 0.25),
      ],
      0.5,
      assessment,
    ),
    [],
  );
});
