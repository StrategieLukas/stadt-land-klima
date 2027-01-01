import { createPublicTranslations } from "../../../src/frontend/server/utils/publicTranslations.js";
import { areaSearchPresentation } from "../../../src/frontend/shared/areaSearchPresentation.js";
import { loggingModule } from "./lib/loggingModules.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { execFileSync } from "node:child_process";
import ts from "typescript";
import * as authContracts from "../../../src/frontend/shared/contracts/auth.js";
import * as searchContracts from "../../../src/frontend/shared/contracts/search.js";
import * as slzContracts from "../../../src/frontend/shared/contracts/slz.js";
import * as i18n from "../../../src/frontend/shared/i18n.js";
import * as urlHelpers from "../../../src/frontend/shared/serviceUrl.js";
import {
  getCandidatePartyLabel,
  getCandidateDisplayName,
  formatCandidateNameAndParty,
} from "../../../src/frontend/shared/candidateParties.js";
import {
  calculateWahlcheckQuestionScore,
  getWahlcheckAnswerOptions,
} from "../../../src/frontend/shared/wahlcheckAnswerOptions.js";
import { calculateAndAddSimilarityScores } from "../../../src/frontend/shared/compareMunicipalities.js";
import { getScorePercentageColor, isRaster } from "../../../src/frontend/shared/utils.js";
import { showsWahlcheckCooperation } from "../../../src/frontend/shared/wahlcheckCooperation.js";

test("Wahlcheck cooperation starts on 23 November 2026 in Berlin using only the creation timestamp", () => {
  for (const value of [undefined, null, "", "invalid", "2026-11-23T00:00:00", "2026-11-22T22:59:59.999Z"])
    assert.equal(showsWahlcheckCooperation(value), false, String(value));
  for (const value of ["2026-11-22T23:00:00Z", "2026-11-23T00:00:00+01:00", "2027-01-01T00:00:00Z"])
    assert.equal(showsWahlcheckCooperation(value), true, value);
});

type Row = Record<string, any>;
const frontend = createRequire(new URL("../../../src/frontend/package.json", import.meta.url));
const vue = frontend("vue");
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));
function load(path: string, dependencies: Row = {}, globals: Row = {}, client = true): Row {
  const module = { exports: {} };
  const source = readFileSync(new URL(`../../../src/frontend/${path}`, import.meta.url), "utf8")
    .replaceAll("import.meta.client", String(client))
    .replaceAll("import.meta.server", String(!client))
    .replaceAll("import.meta.dev", "false");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  runInNewContext(compiled.outputText, {
    module,
    exports: module.exports,
    console: { warn() {}, error() {}, log() {} },
    useContentFetch: () => globals.$fetch,
    require: (id: string) => {
      const logging = loggingModule(id);
      if (logging && !(id in dependencies)) return logging;
      assert.ok(id in dependencies, `${path}: unexpected dependency ${id}`);
      return dependencies[id];
    },
    ...globals,
  });
  return module.exports;
}

const resolveLocale = load("shared/resolveFullLocaleCode.ts").default;
const createTranslator = load("shared/createTranslator.ts").default;

const identity = {
  id: "editor",
  first_name: "Editor",
  email: "editor@example.org",
  role: { id: "role", name: "Administrator" },
};
function storeHarness(client = true) {
  const storage = new Map<string, string>();
  const module = load(
    "stores/auth.ts",
    { vue, "~/shared/contracts/auth": authContracts },
    {
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
        removeItem: (key: string) => storage.delete(key),
      },
    },
    client,
  );
  return { useStore: module.useAuthStore, storage };
}

test("locale resolution supports all three languages, weighted headers, invalid cookies and zero-quality exclusions", () => {
  for (const [input, expected] of [
    ["it-CH", "it-IT"],
    ["en-US", "en-GB"],
    ["de", "de-DE"],
    ["fr;q=1, it;q=0.8, en;q=0.5", "it-IT"],
    ["it;q=0, en;q=0.9", "en-GB"],
    ["en-US;q=0", "de-DE"],
    ["en-US;q=0.9", "en-GB"],
    ["it;q=2, en;q=0.9", "en-GB"],
  ] as const)
    assert.equal(resolveLocale(input), expected);
  for (const input of [null, [], {}, "unsupported", "constructor", "__proto__", "toString", "hasOwnProperty"])
    assert.equal(resolveLocale(input), "de-DE");
  assert.equal(resolveLocale("constructor;q=1, it;q=0.8"), "it-IT");
});

test("translation placeholders, CMS dynamic keys, missing/empty fallbacks and prototype-like keys remain safe", () => {
  const translator = createTranslator([
    { key: "generic.back", value: "Back :name" },
    { key: "cms.extra", value: "CMS" },
    { key: "empty", value: "" },
    { key: "__proto__", value: "Safe" },
  ]);
  assert.equal(translator.t("generic.back", { ":name": "Ada" }), "Back Ada");
  assert.equal(translator.dynamic("cms.extra"), "CMS");
  assert.equal(translator.dynamic("unknown"), "unknown");
  assert.equal(translator.dynamic("unknown :name", { ":name": "Ada" }), "unknown :name");
  assert.equal(translator.dynamic("empty"), "empty");
  assert.equal(translator.dynamic("__proto__"), "Safe");
  assert.equal(translator.dynamic("toString"), "toString");
});

test("translation source completeness and generated key drift are enforced", () => {
  execFileSync(process.execPath, ["scripts/generate-translations.mts", "--check"], {
    cwd: new URL("../../../src/frontend/", import.meta.url),
    stdio: "pipe",
  });
});

test("translator types reject unknown static keys while allowing explicit dynamic CMS keys", () => {
  const dir = mkdtempSync(join(tmpdir(), "slk-translation-types-"));
  try {
    const file = join(dir, "probe.ts");
    const translator = new URL("../../../src/frontend/shared/createTranslator.ts", import.meta.url).pathname;
    writeFileSync(
      file,
      `import createTranslator from ${JSON.stringify(translator)};\nconst { t, dynamic } = createTranslator([]);\nt('generic.back');\ndynamic('runtime.cms.key');\nt('definitely.missing.phase4.key');\n`,
    );
    const program = ts.createProgram([file], {
      noEmit: true,
      strict: true,
      skipLibCheck: true,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      allowImportingTsExtensions: true,
      types: [],
    });
    const errors = ts
      .getPreEmitDiagnostics(program)
      .filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error);
    assert.equal(
      errors.length,
      1,
      errors.map((error) => ts.flattenDiagnosticMessageText(error.messageText, "\n")).join("\n"),
    );
    assert.equal(errors[0]?.code, 2345);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("party identities, simple/differentiated answers, nullable scores and comparison helpers retain behavior", () => {
  assert.equal(getCandidatePartyLabel("CDU/CSU", "Bayern"), "CSU");
  assert.equal(getCandidateDisplayName({ name: "Ada", party: "Gruene" }, "", true), "Grüne");
  assert.equal(formatCandidateNameAndParty({ name: "Ada", party: "SPD" }), "Ada (SPD)");
  assert.deepEqual(
    getWahlcheckAnswerOptions({ simple_answer_mode: true }).map((option) => option.value),
    [0, 2, 4],
  );
  assert.equal(getWahlcheckAnswerOptions(null).length, 5);
  assert.equal(calculateWahlcheckQuestionScore(null, 4), null);
  assert.deepEqual(calculateWahlcheckQuestionScore(0, 4, 2), { distance: 4, points: 0, maxPoints: 8 });
  assert.equal(getScorePercentageColor(null), "rating-na");
  assert.equal(isRaster("image/svg+xml"), false);
  assert.equal(isRaster("image/png"), true);
  assert.ok(
    Number.isFinite(
      calculateAndAddSimilarityScores({ population: 0, geolocation: { lat: 52, lon: 13 } }, [
        { municipality: { population: 0, geolocation: { lat: 52, lon: 13 } } },
      ])[0]?.similarityScore,
    ),
  );
});

test("browser editor state retains identity/CSRF only and retires legacy credential storage", () => {
  const harness = storeHarness();
  const store = harness.useStore();
  harness.storage.set("slk_auth", JSON.stringify({ accessToken: "legacy-secret" }));
  store.setSession({ ...identity, token: "must-not-persist" }, "a".repeat(64));
  assert.equal(harness.useStore(), store);
  assert.equal(harness.storage.size, 0);
  assert.equal("_accessToken" in store, false);
  assert.equal("_refreshToken" in store, false);
  assert.equal("token" in store.user.value, false);
  store.setSession({ ...identity, role: "role" }, "a".repeat(64));
  assert.equal(store.user.value.role, "role");
  store.clearAuth();
  assert.equal(store.isAuthenticated.value, false);
});

test("server authentication state is isolated and cannot establish a browser session", () => {
  const harness = storeHarness(false);
  const first = harness.useStore();
  const second = harness.useStore();
  assert.notEqual(first, second);
  first.setLoading(true);
  assert.equal(second.isLoading.value, false);
  assert.throws(() => first.setSession(identity, "a".repeat(64)), /browser-only/);
  assert.equal(second.user.value, null);
});

function authHarness() {
  const harness = storeHarness();
  const store = harness.useStore();
  const commands: Row[] = [];
  let me: () => Promise<unknown> = async () => ({ user: identity, csrf: "a".repeat(64) });
  const client: Row = { with: () => client };
  const sdk = {
    createDirectus: (url: string) => {
      commands.push({ operation: "createClient", url });
      return client;
    },
    rest: (options: Row) => {
      commands.push({ operation: "rest", options });
    },
  };
  const module = load(
    "composables/useAuth.ts",
    { "@directus/sdk": sdk, "~/stores/auth": { useAuthStore: () => store }, "~/shared/contracts/auth": authContracts },
    {
      window: { location: { origin: "https://website.test" } },
      URL,
      Headers,
      $fetch: async (path: string, options: Row = {}) => {
        commands.push({ operation: path, options });
        if (path === "/api/editor/session/logout") return { success: true };
        return me();
      },
    },
  );
  return {
    ...harness,
    store,
    commands,
    auth: module.useAuth(),
    secondAuth: () => module.useAuth(),
    setMe: (fn: typeof me) => {
      me = fn;
    },
  };
}

test("login, refresh, SDK requests and logout use cookie endpoints and CSRF without exposing JWTs", async () => {
  const harness = authHarness();
  const result = await harness.auth.login({ email: "editor@example.org", password: "password" });
  assert.equal(result.user.id, "editor");
  assert.equal((await harness.auth.refresh()).id, "editor");
  harness.auth.getAuthenticatedClient();
  assert.equal(
    harness.commands.find((command) => command.operation === "createClient")?.url,
    "https://website.test/api/editor/cms",
  );
  const rest = harness.commands.find((command) => command.operation === "rest")!;
  const request = rest.options.onRequest({ headers: { "content-type": "application/json" } });
  assert.equal(request.headers.get("authorization"), null);
  assert.equal(request.headers.get("x-csrf-token"), "a".repeat(64));
  await harness.auth.logout();
  assert.equal(
    harness.commands.find((command) => command.operation.endsWith("/logout"))?.options.headers["x-csrf-token"],
    "a".repeat(64),
  );
  assert.equal(harness.store.isAuthenticated.value, false);
  assert.equal(harness.storage.size, 0);
});

test("cookie-session initialization is coalesced and an in-flight lookup cannot restore logout", async () => {
  const harness = authHarness();
  let resolve!: (user: unknown) => void;
  harness.setMe(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const first = harness.auth.initialize();
  const second = harness.secondAuth().initialize();
  await new Promise((done) => setImmediate(done));
  assert.equal(harness.commands.filter((command) => command.operation === "/api/editor/session").length, 1);
  await harness.auth.logout();
  resolve({ user: identity, csrf: "a".repeat(64) });
  await Promise.all([first, second]);
  assert.equal(harness.store.isAuthenticated.value, false);
});

test("public dictionaries share pending reads, isolate locales and expire stale fallback", async () => {
  let now = 0;
  let calls = 0;
  let failures = 0;
  const get = createPublicTranslations(() => now);
  const dictionary = [{ key: "generic.back", language: "de-DE", value: "Zurück" }];
  const read = async () => {
    calls++;
    return dictionary;
  };
  const failed = () => {
    failures++;
  };
  const unavailable = async () => {
    throw new Error("offline");
  };
  await Promise.all([get("de-DE", read, failed), get("de-DE", read, failed)]);
  assert.deepEqual(await get("de-DE", read, failed), dictionary);
  assert.equal(calls, 1);
  now = 16_000;
  assert.deepEqual(await get("de-DE", unavailable, failed), dictionary);
  assert.deepEqual(await get("it-IT", read, failed), []);
  assert.deepEqual(await get("en-GB", unavailable, failed), []);
  now = 600_000;
  assert.deepEqual(await get("de-DE", async () => [], failed), []);
  assert.equal(failures, 4);
});

test("server and client plugins share the request locale and translations without exposing SDK credentials", async () => {
  for (const embedded of [false, true])
    for (const language of i18n.locales) {
      const expectedLocale = embedded ? "de-DE" : language;
      const states = new Map<string, Row>();
      const state = (key: string, init: () => unknown) => {
        if (!states.has(key)) states.set(key, vue.ref(init()));
        return states.get(key);
      };
      const translations = [{ key: "generic.back", value: expectedLocale }];
      const config = {
        public: { appEnv: "test" },
        directusServerUrl: "http://cms.test",
        directusFrontendServerToken: "private-canary",
      };
      const app = {
        defineNuxtPlugin: (factory: unknown) => factory,
        useCookie: () => ({ value: embedded ? language : null }),
        useRequestEvent: () => undefined,
        useRequestURL: () =>
          new URL(embedded ? "http://site.test/embed/wahlcheck/test" : "http://site.test/elections/wahlcheck/test"),
        useRuntimeConfig: () => config,
        useState: state,
        useRequestHeaders: () => ({ "accept-language": language }),
      };
      const sdkClient: Row = { with: () => sdkClient, request: async () => translations };
      const dependencies = {
        "#app": app,
        "../server/utils/publicTranslations": { publicTranslations: createPublicTranslations() },
        "../server/utils/publicCmsObservation": { observeCmsFetch: () => {} },
        "~/shared/resolveFullLocaleCode": { __esModule: true, default: resolveLocale },
        "~/shared/createTranslator": { __esModule: true, default: createTranslator },
        "~/shared/i18n": i18n,
        "~/shared/serviceUrl": urlHelpers,
        "@directus/sdk": {
          createDirectus: () => sdkClient,
          rest() {},
          staticToken() {},
          readTranslations() {},
          withOptions(command: unknown, options: RequestInit) {
            assert.ok(options.signal instanceof AbortSignal);
            return command;
          },
        },
      };
      const server = await load(
        "plugins/directus.server.ts",
        dependencies,
        { Map, useState: state, useHead() {}, AbortSignal },
        false,
      ).default();
      app.useCookie = () => {
        throw new Error("Browser cookie access denied");
      };
      const client = await load("plugins/directus.client.ts", dependencies, {
        useState: state,
        document: { documentElement: { getAttribute: () => "de" } },
        $fetch: async () => {
          throw new Error("Hydrated translations must be reused");
        },
      }).default();
      assert.equal(server.provide.locale, expectedLocale);
      assert.equal(client.provide.locale, expectedLocale);
      assert.equal(client.provide.t("generic.back"), expectedLocale);
      assert.ok(!JSON.stringify([...states]).includes("private-canary"));
      assert.ok(!("directus" in server.provide) && !("directus" in client.provide));
    }
});

test("SSR coalesces public translations per locale, isolates each payload and retries failed refreshes", async () => {
  let now = 0;
  let language = "de-DE";
  let calls = 0;
  let failure: "empty" | "invalid" | "network" | null = null;
  let state = new Map<string, Row>();
  const sdk: Row = {
    with: () => sdk,
    async request({ filter, fields }: Row) {
      calls++;
      assert.deepEqual(plain(fields), ["language", "key", "value"]);
      if (failure === "network") throw new Error("unavailable");
      if (failure === "invalid") return [{ key: "generic.back", value: 42 }];
      if (failure === "empty") return [];
      return [{ key: "generic.back", value: filter.language._eq }];
    },
  };
  const plugin = load(
    "plugins/directus.server.ts",
    {
      "#app": {
        defineNuxtPlugin: (factory: unknown) => factory,
        useRequestURL: () => new URL("http://site.test/jobs"),
        useCookie: () => ({ value: language }),
        useRequestEvent: () => undefined,
        useState: (key: string, init: () => unknown) => {
          const ref = vue.ref(init());
          state.set(key, ref);
          return ref;
        },
        useRuntimeConfig: () => ({ public: {}, directusServerUrl: "http://cms.test" }),
      },
      "../server/utils/publicCmsObservation": {},
      "../server/utils/publicTranslations": { publicTranslations: createPublicTranslations(() => now) },
      "~/shared/resolveFullLocaleCode": { __esModule: true, default: resolveLocale },
      "~/shared/createTranslator": { __esModule: true, default: createTranslator },
      "~/shared/i18n": i18n,
      "~/shared/serviceUrl": urlHelpers,
      "@directus/sdk": {
        createDirectus: () => sdk,
        staticToken() {},
        rest() {},
        readTranslations: (query: Row) => query,
        withOptions(query: Row, options: RequestInit) {
          assert.ok(options.signal instanceof AbortSignal);
          return query;
        },
      },
    },
    { Map, AbortSignal, useHead() {} },
    false,
  ).default;
  async function render() {
    state = new Map();
    const snapshot = state;
    const { provide } = await plugin();
    return { label: provide.t("generic.back"), messages: snapshot.get("directus-translations")!.value };
  }
  const [first, second] = await Promise.all([render(), render()]);
  assert.equal(calls, 1);
  first.messages.clear();
  assert.equal(second.messages.size, 1);
  assert.equal((await render()).label, "de-DE");
  assert.equal(calls, 1);
  language = "it-IT";
  assert.equal((await render()).label, "it-IT");
  assert.equal(calls, 2);
  now = 15_000;
  failure = "network";
  assert.equal((await render()).label, "it-IT");
  assert.equal(calls, 3);
  now = 600_000;
  for (const kind of ["empty", "invalid", "network"] as const) {
    failure = kind;
    assert.equal((await render()).label, "generic.back");
  }
  failure = null;
  assert.equal((await render()).label, "it-IT");
  assert.equal(calls, 7);
});

test("service configuration rejects credentials and unsafe URLs without echoing their values", () => {
  assert.equal(urlHelpers.serviceBaseUrl("/api/stadtlandzahl/", ""), "/api/stadtlandzahl");
  for (const url of [
    "javascript:alert(1)",
    "https://user:private-password@example.org/",
    "https://example.org/?secret=private-password",
    "//other.example.org",
    {},
  ]) {
    assert.throws(
      () => urlHelpers.serviceBaseUrl(url, ""),
      (error) => error instanceof Error && error.message === "Invalid service URL",
    );
  }
});

test("external area/render contracts reject malformed responses rather than exporting unchecked values", () => {
  assert.equal(
    searchContracts.AreaSchema.safeParse({ ars: "11", name: "Berlin", prefix: "Stadt", population: "wrong" }).success,
    false,
  );
  assert.equal(
    slzContracts.RenderResponseSchema.safeParse({ render_elements: [{ plot_id: "x", type: "unsupported" }] }).success,
    false,
  );
  assert.equal(
    slzContracts.RenderResponseSchema.parse({ render_elements: [], narrative_steps: [] }).render_elements.length,
    0,
  );
});

test("clearing or replacing a search prevents a late response from restoring stale results", async () => {
  const pending: Promise<void>[] = [];
  const requests = new Map<string, (value: unknown) => void>();
  const debounce = (callback: (...args: any[]) => Promise<void>) =>
    Object.assign(
      (...args: any[]) => {
        const promise = callback(...args);
        pending.push(promise);
        return promise;
      },
      { cancel() {} },
    );
  const { useUnifiedSearch } = load(
    "composables/useUnifiedSearch.ts",
    {
      vue,
      "lodash/debounce.js": debounce,
      "~/shared/contracts/search": searchContracts,
      "~/shared/areaSearchPresentation": { areaSearchPresentation },
      "~/shared/utils": { getScorePercentageColor, getStateFromArs: () => "State" },
      "~/shared/municipality-score-publishing": { isMunicipalityScoreComplete: () => false },
    },
    {
      AbortController,
      useNuxtApp: () => ({ $t: (key: string) => key }),
      $fetch: (url: string) => {
        if (url === "/api/area-search") return Promise.resolve([]);
        if (url === "/api/public/municipalities") return Promise.resolve({ municipalities: [] });
        return new Promise((resolve) => requests.set(new URL(url, "http://test").searchParams.get("q")!, resolve));
      },
    },
  );
  const search = useUnifiedSearch();
  const hit = (id: string) => ({ hits: [{ id, type: "page", title: id, url: "/page" }] });
  search.search("old");
  search.search("new");
  requests.get("new")!(hit("new"));
  await pending[1];
  requests.get("old")!(hit("old"));
  await pending[0];
  assert.equal(search.flatResults.value[0].id, "new");
  search.search("late");
  search.clear();
  requests.get("late")!(hit("late"));
  await pending[2];
  assert.deepEqual(plain(search.flatResults.value), []);
  assert.equal(search.isLoading.value, false);
});

test("translation fallback returns every key beyond the first 1000, validates queries and strips private data", async () => {
  const rows = Array.from({ length: 1071 }, (_, index) => ({
    key: `key.${index}`,
    value: "Value",
    language: "it-IT",
    privateNote: "secret",
  }));
  const queries: Row[] = [];
  const handler = load("server/api/public/translations.get.ts", {
    "@directus/sdk": {
      readTranslations: (query: Row) => {
        queries.push(query);
        return query;
      },
    },
    h3: {
      defineEventHandler: (fn: unknown) => fn,
      getQuery: (event: Row) => event.query,
      setResponseHeader() {},
      createError: (options: Row) => Object.assign(new Error("Controlled translation error"), options),
    },
    "../../utils/directusServerClient": { createTypedDirectusServerClient: () => ({ request: async () => rows }) },
    "~/shared/i18n": i18n,
  }).default;
  const result = await handler({ query: { language: "it-IT" } });
  assert.equal(result.translations.length, 1071);
  assert.equal(queries[0]?.limit, -1);
  assert.ok(!JSON.stringify(result).includes("secret"));
  assert.equal(queries[0]?.filter.language._eq, "it-IT");
  for (const query of [{ language: "fr" }, { language: ["de-DE"] }, { keys: ["bad"] }, { keys: "x".repeat(16001) }]) {
    await assert.rejects(() => handler({ query }), { statusCode: 400 });
  }
  rows[0]!.value = null as never;
  await assert.rejects(() => handler({ query: {} }), { statusCode: 502 });
});

test("municipality manifest cache coalesces requests, separates origins and retries malformed replies", async () => {
  const calls: string[] = [];
  let now = 1;
  let malformed = true;
  const module = load(
    "composables/useMunicipalitiesManifest.ts",
    { zod: frontend("zod"), "~/shared/contracts/search": searchContracts },
    {
      Date: { now: () => now },
      $fetch: async (url: string) => {
        calls.push(url);
        return malformed ? { byState: { DE: [null] } } : { byState: {} };
      },
    },
  );
  const fetch = module.fetchMunicipalitiesManifest;
  assert.equal(await fetch("https://one.test"), null);
  assert.equal(await fetch("https://one.test"), null);
  assert.equal(calls.length, 1);
  malformed = false;
  now += 5001;
  await Promise.all([fetch("https://one.test"), fetch("https://one.test")]);
  assert.equal(calls.length, 2);
  await fetch("https://two.test");
  assert.equal(calls.length, 3);
  module.clearMunicipalitiesManifestCache();
  await fetch("https://one.test");
  assert.equal(calls.length, 4);
});

test("collection rendering validates both paths, resolves narrative plot IDs and clears stale diagrams on failure", async () => {
  const replies: unknown[] = [];
  const requests: { url: string; params?: Record<string, unknown> }[] = [];
  const { useCollectionRender } = load(
    "composables/useCollectionRender.ts",
    { vue, "~/shared/contracts/slz": slzContracts },
    {
      useNuxtApp: () => ({ $locale: "en-GB" }),
      $fetch: async (url: string, options?: { params?: Record<string, unknown> }) => {
        requests.push({ url, ...options });
        return replies.shift();
      },
    },
  );
  const render = useCollectionRender("https://data.test");
  const element = { plot_id: "plot", type: "kpi", vegalite_spec: null };
  const narrative = {
    index: 0,
    title: { "de-DE": "Title" },
    description: {},
    layout: "default",
    plot_ids: ["plot", "absent"],
  };
  replies.push({ id: "collection", title: { "de-DE": "Collection" }, description: {}, render_elements: [element] });
  await render.load("collection");
  assert.equal(render.steps.value[0].elements[0].plot_id, "plot");
  replies.push({ render_elements: [element], narrative_steps: [narrative] });
  await render.loadFromRender("collection", "11");
  assert.deepEqual(plain(requests.at(-1)), {
    url: "https://data.test/api/collections/collection/render/",
    params: { area: "11", lang: "en-US" },
  });
  assert.equal(render.steps.value[0].elements.length, 1);
  assert.equal(render.elementByPlotId.value.size, 1);
  replies.push({ render_elements: [{ type: "invalid" }] });
  await render.loadFromRender("collection", "11");
  assert.equal(render.error.value, true);
  assert.equal(render.steps.value.length, 0);
  assert.equal(render.elementByPlotId.value.size, 0);
  await render.load("collection", { id: 123 });
  assert.equal(render.error.value, true);
  assert.equal(render.loading.value, false);
});

test("SSR UI state is request-scoped and the embedded search bridge does not share server callbacks", () => {
  let states = new Map<string, Row>();
  const state = (key: string, init: () => unknown) => {
    if (!states.has(key)) states.set(key, vue.ref(init()));
    return states.get(key);
  };
  const { useHeaderHeight } = load("composables/useHeaderHeight.ts", {}, { useState: state }, false);
  const first = useHeaderHeight();
  first.value = 99;
  assert.equal(useHeaderHeight().value, 99);
  states = new Map();
  assert.equal(useHeaderHeight().value, 146);
  const { useEmbeddedSearchBridge } = load(
    "composables/useEmbeddedSearchBridge.ts",
    { vue },
    { useNuxtApp: () => ({ $t: (key: string) => key }) },
    false,
  );
  const bridge = useEmbeddedSearchBridge();
  let focused = false;
  bridge.registerFocusInput(() => {
    focused = true;
  });
  bridge.focusHeaderInput();
  assert.equal(focused, true);
  assert.equal(useEmbeddedSearchBridge().hasHeaderInput, false);
});

test("StadtLandZahl plugin validates real REST/GraphQL replies, exact region prefixes and pagination cycles", async () => {
  const queries: Row[] = [];
  const replies: unknown[] = [];
  let json: unknown = null;
  let clients = 0;
  class ApolloClient {
    constructor() {
      clients++;
    }
    async query(query: Row) {
      queries.push(query);
      return { data: replies.shift() };
    }
  }
  const plugin = load(
    "plugins/stadt-land-zahl-api.client.ts",
    {
      zod: frontend("zod"),
      "~/shared/serviceUrl": urlHelpers,
      "~/shared/contracts/search": searchContracts,
      "~/shared/areaSearchPresentation": { areaSearchPresentation },
      "~/shared/contracts/slz": slzContracts,
      "#app": { useRuntimeConfig: () => ({ public: { stadtlandzahlBaseUrl: "/api/stadtlandzahl" } }) },
      "@apollo/client/core": { ApolloClient, HttpLink: class {}, InMemoryCache: class {} },
      "graphql-tag": (parts: TemplateStringsArray, ...values: unknown[]) =>
        parts.reduce((query, part, index) => query + part + (values[index] ?? ""), ""),
    },
    {
      defineNuxtPlugin: (fn: unknown) => fn,
      URLSearchParams,
      $fetch: async () => json,
      fetch: async () => ({ ok: true, json: async () => json }),
    },
  ).default();
  const api = plugin.provide.stadtlandzahlAPI;
  assert.equal(clients, 0, "Hydration must not construct Apollo");
  json = [];
  await api.searchAdministrativeAreas("Berlin");
  assert.equal(clients, 0, "REST search does not need Apollo");
  const [a, b] = await Promise.all([plugin.provide.getGraphql(), plugin.provide.getGraphql()]);
  assert.equal(a.apolloClient, b.apolloClient);
  assert.equal(clients, 1);
  const area = { ars: "110000000000", prefix: "Stadt", name: "Berlin", population: 1 };
  const page = (nodes: unknown[], hasNextPage: boolean, endCursor: string | null) => ({
    allAdministrativeAreas: { edges: nodes.map((node) => ({ node })), pageInfo: { hasNextPage, endCursor } },
  });
  replies.push(page([area, { ...area, ars: "991100000000" }], true, "next"), page([area], false, null));
  const municipalities = await api.fetchMunicipalitiesInRegion("110000000000", 2);
  assert.equal(municipalities.length, 2);
  assert.equal(queries[0]?.variables.ars_Icontains, "11");
  assert.equal(queries[1]?.variables.after, "next");
  const count = queries.length;
  assert.deepEqual(plain(await api.fetchHistogramData("bad } query {", "value")), []);
  assert.equal(queries.length, count, "Invalid selectors never reach GraphQL");
  replies.push(page([area], true, "a"), page([area], true, "b"), page([area], true, "a"));
  assert.deepEqual(plain(await api.fetchHistogramData("population_data", "population")), []);
  assert.equal(queries.length, count + 3, "A multi-page cursor cycle terminates");
  json = {
    ...area,
    contained_by: [
      { ars: "1", name: "State", level: 2, prefix: "Land" },
      { ars: "0", name: "Country", level: 1, prefix: "Staat" },
    ],
  };
  const stats = await api.fetchStatsByARS(area.ars);
  assert.equal(stats.state, "State");
  assert.equal(stats.contained_by[0].level, 1);
  json = [area];
  assert.equal((await api.searchAdministrativeAreas("Berlin")).length, 1);
  json = { malformed: true };
  assert.deepEqual(plain(await api.searchAdministrativeAreas("Berlin")), []);
  assert.equal(await api.fetchStatsByARS(area.ars), null);
  json = { render_elements: [{ type: "invalid" }] };
  await assert.rejects(() => api.fetchCollectionRender("collection", area.ars));
});
