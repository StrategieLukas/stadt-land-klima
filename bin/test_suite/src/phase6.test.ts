import registration from "../../../src/directus/extensions/editor-manager/src/registration.js";
import { equivalentMunicipalities } from "../../../src/frontend/shared/municipalityArsData.js";
import {
  directoryArs,
  municipalityKeys,
  preciseMunicipalityArs,
} from "../../../src/frontend/shared/municipalityArs.js";
import { isPageSlug, pageModes, pagePlacement } from "../../../src/frontend/shared/pageRouting.js";
import { ORGANISATION_TEAM_KEY } from "../../../src/frontend/shared/organisationTeamKeys.js";
import { newsletterErrorKey } from "../../../src/frontend/shared/requestError.js";
import * as searchDocumentContent from "../../../src/frontend/shared/searchDocumentContent.js";
import { PUBLIC_NUXT_ROUTES } from "../../../src/frontend/shared/publicRoutes.js";
import { staticSearchMessages } from "../../../src/frontend/shared/staticSearchMessages.js";
import { loggingModule } from "./lib/loggingModules.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { createHash, createHmac } from "node:crypto";
import ts from "typescript";
import { singleRouteValue, routeSlug, routeText } from "../../../src/frontend/shared/routeValues.js";
import {
  ClimateToolSchema,
  ContentPageSchema,
  TeamMemberSchema,
} from "../../../src/frontend/shared/contracts/content.js";
import {
  FeedbackRequestSchema,
  RegistrationRequestSchema,
  NewsletterRequestSchema,
  GenericFormRequestSchema,
  NewsletterListsSchema,
  MunicipalityPdfRequestSchema,
  ElectionPdfRequestSchema,
} from "../../../src/frontend/shared/contracts/submissions.js";
import {
  checkedWahlcheckState,
  checkedWahlcheckSession,
  ElectionTeamSchema,
} from "../../../src/frontend/shared/contracts/elections.js";
import { WahlcheckEmbedHostMessageSchema } from "../../../src/frontend/shared/wahlcheckEmbed.js";
import { StatisticsSchema } from "../../../src/frontend/shared/contracts/municipality.js";
import { SummarySchema, CollectionsResponseSchema } from "../../../src/frontend/shared/contracts/slz.js";
import { formatKpiValue, kpiValueFromAggregate } from "../../../src/frontend/utils/dataProducts.js";
import { resolveDataAttribution } from "../../../src/frontend/utils/dataAttribution.js";
import { kMeans, pairwiseDominance, statisticsDatum } from "../../../src/frontend/shared/statistics.js";
import { formatProjectDate } from "../../../src/frontend/shared/projectDate.js";
import { resolveMailRecipient } from "../../../src/frontend/server/utils/mailRouting.js";

test("illegal content notices require precise, safe reporting data and allow the statutory exception", () => {
  const ordinary = {
    title: "Test",
    type: "illegal_content",
    content: "Explanation",
    name: "Reporter",
    contact: "reporter@example.org",
    altcha: "proof",
    mathChallenge: { token: "challenge", answer: "1" },
  };
  const notice = { location: "https://example.org/item#position", goodFaith: true, contactException: false };
  assert(FeedbackRequestSchema.safeParse({ ...ordinary, notice }).success);
  assert(!FeedbackRequestSchema.safeParse(ordinary).success);
  assert(!FeedbackRequestSchema.safeParse({ ...ordinary, notice: { ...notice, goodFaith: false } }).success);
  assert(
    !FeedbackRequestSchema.safeParse({ ...ordinary, notice: { ...notice, location: "javascript:alert(1)" } }).success,
  );
  assert(!FeedbackRequestSchema.safeParse({ ...ordinary, name: "", contact: "", notice }).success);
  assert(
    FeedbackRequestSchema.safeParse({
      ...ordinary,
      name: "",
      contact: "",
      notice: { ...notice, contactException: true },
    }).success,
  );
  assert(FeedbackRequestSchema.safeParse({ ...ordinary, type: "privacy_request" }).success);
  assert(!FeedbackRequestSchema.safeParse({ ...ordinary, type: "privacy_request", notice }).success);
});

const frontend = createRequire(new URL("../../../src/frontend/package.json", import.meta.url));
type Row = Record<string, any>;
const h3 = {
  defineEventHandler: (fn: unknown) => fn,
  getQuery: (event: Row) => event.query ?? {},
  getRouterParam: (event: Row, key: string) => event.params?.[key],
  setResponseHeader() {},
  readBody: async (event: Row) => event.body,
  createError: (options: Row) => Object.assign(new Error(options.statusMessage ?? options.message), options),
};
function load(path: string, dependencies: Row = {}, globals: Row = {}): Row {
  const module = { exports: {} };
  const compiled = ts.transpileModule(readFileSync(new URL("../../../src/frontend/" + path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const requireModule = (id: string): unknown => {
    if (id in dependencies) return dependencies[id];
    const logging = loggingModule(id);
    if (logging) return logging;
    if (id === "h3") return h3;
    if (id.endsWith("/rateLimit")) return { rateLimit: async () => true };
    if (["zod", "sanitize-html", "node:crypto"].includes(id)) return frontend(id);
    if (id.endsWith("/municipalityDirectory"))
      return load("server/utils/municipalityDirectory.ts", {
        "./stadtlandzahl": { fetchStadtlandzahl: async () => ({ results: [] }) },
      });
    if (id.startsWith("~/shared/")) return frontend("./" + id.slice(2) + ".ts");
    if (id.endsWith("/organisationLogos")) return load("server/utils/organisationLogos.ts");
    if (id.endsWith("/cmsValue")) return load("server/utils/cmsValue.ts");
    if (id.endsWith("/parseCms")) return load("server/utils/parseCms.ts");
    if (id.endsWith("/publicQuery")) return load("server/utils/publicQuery.ts");
    if (id.endsWith("/measureCatalogPdf")) return load("server/utils/measureCatalogPdf.ts", dependencies, globals);
    if (id.endsWith("/pdfService")) return load("server/utils/pdfService.ts", dependencies, globals);
    if (id.endsWith("/pdfResponse")) return load("server/utils/pdfResponse.ts");
    throw new Error("Unexpected import in " + path + ": " + id);
  };
  runInNewContext(compiled.outputText, {
    module,
    exports: module.exports,
    require: requireModule,
    ...h3,
    Buffer,
    URL,
    URLSearchParams,
    Date,
    process,
    console: { warn() {}, error() {} },
    ...globals,
  });
  return module.exports;
}
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));

test("mail routes resolve explicit recipients and Authentik groups with community defaults", async (t) => {
  for (const route of ["localteam", "localteam_registration"] as const)
    assert.equal(await resolveMailRecipient({}, route), "community@stadt-land-klima.de");
  assert.equal(
    await resolveMailRecipient({ mailRecipients: '{"press":"news@example.org"}' }, "press"),
    "news@example.org",
  );
  await assert.rejects(
    resolveMailRecipient(
      { mailRecipients: JSON.stringify({ press: "x@example.org\r\nBcc: other@example.org" }) },
      "press",
    ),
    /Invalid mail address/,
  );
  const id = "4b565548-3949-458d-87c0-d84feb0e333b";
  const config = {
    mailRecipients: '{"localteam_join":"lokalteams","localteam_registration":"lokalteams"}',
    authentikMailGroups: JSON.stringify({ lokalteams: id }),
    authentikUrl: "https://identity.example.org",
    authentikToken: "private-token",
  };
  const fetchGroup = t.mock.method(globalThis, "fetch", async (url: URL, options: RequestInit) => {
    assert.equal(url.href, `https://identity.example.org/api/v3/core/groups/${id}/`);
    assert.equal(options.redirect, "error");
    assert.equal(new Headers(options.headers).get("authorization"), "Bearer private-token");
    return Response.json({ pk: id, name: "Local teams", attributes: { mail: "community@example.org" } });
  });
  assert.deepEqual(
    await Promise.all([
      resolveMailRecipient(config, "localteam"),
      resolveMailRecipient(config, "localteam_registration"),
    ]),
    ["community@example.org", "community@example.org"],
  );
  assert.equal(fetchGroup.mock.callCount(), 1);
  await assert.rejects(
    resolveMailRecipient({ ...config, authentikMailGroups: "{}" }, "localteam"),
    /unknown Authentik group/,
  );
});

const registrationBody = {
  mode: "create",
  firstName: "Ada",
  lastName: "Example",
  email: "test@example.invalid",
  ars: "123456789012",
  municipalityName: "Test town",
  altcha: "mocked-proof",
  mathChallenge: { token: "mocked-token", answer: "4" },
};

function registrationRoute(
  fetch: (url: string, options: Row) => Promise<unknown>,
  options: { captcha?: boolean; rate?: boolean; welcomeFailure?: boolean } = {},
) {
  return load(
    "server/api/register-municipality.post.ts",
    {
      "../utils/abuseProtection": { abuseProtection: () => ({ hmacKey: "test-key", devMode: false }) },
      "../utils/verifyAltcha": { verifyAltcha: async () => options.captcha ?? true },
      "../utils/verifyMathChallenge": { verifyMathChallenge: () => options.captcha ?? true },
      "../utils/rateLimit": { rateLimit: async () => options.rate ?? true },
      "../utils/registrationMunicipality": {
        registrationMunicipalities: async (registrationArs: string) => ({
          legacyName: undefined,
          matches: [],
          keys: [registrationArs],
          registrationArs,
        }),
      },
      "../utils/sendDirectusMailFlow": {
        sendDirectusMailFlow: async (_flow: string, _origin: string, _token: string, mail: Row) => {
          assert.equal(mail.to, "test@example.invalid");
          if (options.welcomeFailure) throw new Error("transport unavailable");
        },
      },
    },
    {
      useRuntimeConfig: () => ({
        directusServerUrl: "http://cms.internal",
        directusAdminToken: "private-token",
        directusFlowWelcomeEmail: "welcome-flow",
      }),
      readRequestBody: async (event: Row) => event.body,
      $fetch: fetch,
    },
  ).default;
}

test("Aachen registration finds the existing municipal team from either directory key without guessing nearby towns", async () => {
  const municipal = "053340002002";
  const directory = "053340002000";
  assert.deepEqual(municipalityKeys("053340002003"), ["053340002003"]);
  const { registrationMunicipalities } = load("server/utils/registrationMunicipality.ts", {
    "@directus/sdk": { readItems: (_collection: string, query: Row) => query },
    "./directusServerClient": {
      createDirectusServerClient: () => ({
        request: async (query: Row) => {
          assert.deepEqual(plain(query.filter._or[0].ars._in), [directory, municipal]);
          return [{ ars: municipal, localteam_id: "existing" }];
        },
      }),
    },
    "./stadtlandzahl": {
      fetchStadtlandzahl: async () => {
        throw new Error("offline");
      },
    },
  });
  for (const ars of [directory, municipal]) {
    const result = await registrationMunicipalities(ars, "Aachen");
    assert.equal(result.registrationArs, municipal);
    assert.equal(result.matches[0].localteam_id, "existing");
  }
});

test("verified ARS pairs use one registration identity in either direction, without secondary searches", async () => {
  assert.equal(equivalentMunicipalities.length, 3278);
  assert.equal(new Set(equivalentMunicipalities.map(directoryArs)).size, 3278);
  for (const key of equivalentMunicipalities) {
    const directory = directoryArs(key);
    assert.match(key, /^(0[1-9]|1[0-6])\d{10}$/);
    assert.notEqual(key, directory);
    assert.equal(preciseMunicipalityArs(directory), key);
    assert.deepEqual(municipalityKeys(key), municipalityKeys(directory));
  }
  // Eberbach's Verwaltungsgemeinschaft and city have different boundaries.
  for (const key of ["082265001000", "082265001013", "081235001000", "110000000000"]) {
    assert.deepEqual(municipalityKeys(key), [key]);
  }
  const parent = "051660016000",
    child = "051660016016";
  for (const existing of [null, parent, child]) {
    const { registrationMunicipalities } = load("server/utils/registrationMunicipality.ts", {
      "@directus/sdk": { readItems: (_collection: string, query: Row) => query },
      "./directusServerClient": {
        createDirectusServerClient: () => ({
          request: async (query: Row) => {
            assert.deepEqual(plain(query.filter._or[0].ars._in), [parent, child]);
            return existing ? [{ ars: existing, localteam_id: "team" }] : [];
          },
        }),
      },
      "./stadtlandzahl": { fetchStadtlandzahl: async () => assert.fail("Unnecessary lookup") },
    });
    for (const ars of [parent, child]) {
      const result = await registrationMunicipalities(ars, "Nettetal");
      assert.equal(result.registrationArs, existing ?? child);
    }
  }
});

test("local-team registration reports founding mail acceptance only with a reset link", async () => {
  for (const scenario of ["accepted", "welcome-failed", "reset-fallback", "info-failed"]) {
    const calls: string[] = [];
    const handler = registrationRoute(
      async (url, options) => {
        const path = new URL(url).pathname;
        calls.push(path);
        if (path === "/localteam-registration") {
          assert.equal(options.headers.Authorization, "Bearer private-token");
          assert.deepEqual(plain(options.body.keys), [registrationBody.ars]);
          assert.equal(options.body.altcha, undefined);
          assert.equal(options.body.mathChallenge, undefined);
          return { name: "Test town", notify: scenario !== "info-failed", membersNotified: false };
        }
        if (path === "/generate-reset-link") {
          if (scenario === "reset-fallback") throw new Error("reset-link unavailable");
          return { url: "https://cms.example/admin/reset-password?token=private-reset-token" };
        }
        if (path === "/auth/password/request") return {};
        throw new Error("Unexpected registration request " + path);
      },
      { welcomeFailure: scenario === "welcome-failed" },
    );
    const result = await handler({ body: registrationBody });
    assert.equal(result.success, true, scenario);
    assert.deepEqual(plain(result.steps), {
      user: true,
      team: true,
      notify: scenario !== "info-failed",
      welcome: scenario !== "welcome-failed",
      email: ["accepted", "info-failed"].includes(scenario),
    });
    assert.equal(calls.includes("/auth/password/request"), ["reset-fallback", "welcome-failed"].includes(scenario));
    assert.ok(!JSON.stringify(result).includes("private-reset-token"));
  }
});

test("registration validates CAPTCHA, rate limit, member notification and stale actions before exposing any result", async () => {
  for (const notifyMembers of [true, false]) {
    const handler = registrationRoute(async (url, options) => {
      assert.equal(new URL(url).pathname, "/localteam-registration");
      assert.equal(options.body.mode, "join");
      assert.equal(options.body.notifyMembers, notifyMembers);
      return { name: "Test town", notify: true, membersNotified: notifyMembers, userId: "private-id" };
    });
    const result = await handler({ body: { ...registrationBody, mode: "join", notifyMembers } });
    assert.equal(result.membersNotified, notifyMembers);
    assert.equal(result.steps.email, true);
    assert.ok(!JSON.stringify(result).includes("private-id"));
  }

  for (const [options, extra, statusCode] of [
    [{ captcha: false }, {}, 400],
    [{ rate: false }, {}, 429],
    [{}, { role: "admin" }, 400],
    [{}, { keys: ["051660016000", "051660016016"] }, 400],
  ] as const) {
    let calls = 0;
    const handler = registrationRoute(async () => {
      calls++;
    }, options);
    await assert.rejects(handler({ body: { ...registrationBody, ...extra } }), { statusCode });
    assert.equal(calls, 0);
  }

  for (const [code, key] of [
    ["REGISTRATION_TEAM_CHANGED", "localteam.register.error.team_changed"],
    ["REGISTRATION_EMAIL_EXISTS", "localteam.register.error.email_registered"],
  ]) {
    const handler = registrationRoute(async () => {
      throw Object.assign(new Error("Conflict"), { status: 409, data: { code } });
    });
    await assert.rejects(
      handler({ body: registrationBody }),
      (error: Row) => error.statusCode === 409 && error.data.errorKey === key,
    );
  }
});

test("all pages parse and their scripts use TypeScript", () => {
  const compiler = frontend(
    "@vue/compiler-sfc",
  ) as typeof import("../../../src/frontend/node_modules/@vue/compiler-sfc/dist/compiler-sfc.js");
  const root = new URL("../../../src/frontend/pages/", import.meta.url);
  let count = 0;
  for (const name of readdirSync(root, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".vue"))) {
    const { descriptor, errors } = compiler.parse(readFileSync(new URL(name, root), "utf8"));
    assert.deepEqual(errors, [], name);
    for (const script of [descriptor.script, descriptor.scriptSetup]) if (script) assert.equal(script.lang, "ts", name);
    count++;
  }
  assert.ok(count >= 35);
  const components = new URL("../../../src/frontend/components/", import.meta.url);
  for (const name of readdirSync(components, { recursive: true, encoding: "utf8" }).filter((name) =>
    name.endsWith(".vue"),
  )) {
    const { descriptor } = compiler.parse(readFileSync(new URL(name, components), "utf8"));
    assert.equal(descriptor.template?.lang, undefined, "Template checks require native HTML: " + name);
  }
});

test("route values distinguish absent, repeated, invalid and supported input", () => {
  for (const value of [undefined, null, ["a"], ["a", "b"], {}, 1]) {
    assert.equal(singleRouteValue(value), undefined);
    assert.equal(routeSlug(value), undefined);
    assert.equal(routeText(value, 200), "");
  }
  for (const value of ["../secret", "a/b", "", "a".repeat(161)]) assert.equal(routeSlug(value), undefined);
  assert.equal(routeSlug("some-page-2"), "some-page-2");
  assert.equal(routeText("äöü", 3), "äöü");
  assert.equal(routeText("long", 3), "");
});

test("Wahlcheck embed messages reject malformed, unbounded and unexpected host data", () => {
  assert.ok(WahlcheckEmbedHostMessageSchema.safeParse({ type: "slk:wahlcheck:init", version: 1 }).success);
  const viewport = { type: "slk:wahlcheck:viewport", version: 1, top: 120, height: 800 };
  assert.ok(WahlcheckEmbedHostMessageSchema.safeParse(viewport).success);
  for (const input of [
    null,
    { type: "slk:wahlcheck:init", version: 2 },
    { type: "slk:wahlcheck:init", version: 1, answers: {} },
    { ...viewport, top: -1 },
    { ...viewport, height: Infinity },
    { ...viewport, top: NaN },
    { ...viewport, height: "800" },
    { ...viewport, height: 1_000_001 },
    { ...viewport, type: "slk:wahlcheck:resize" },
  ])
    assert.equal(WahlcheckEmbedHostMessageSchema.safeParse(input).success, false);
});

test("content contracts project private fields and reject unsafe links and malformed records", () => {
  const page = { id: "id", slug: "index", name: "Home", contents: null, status: "published", secret: "hidden" };
  assert.equal("secret" in ContentPageSchema.parse(page), false);
  assert.equal(ContentPageSchema.safeParse({ ...page, status: "draft" }).success, false);
  assert.equal(ContentPageSchema.safeParse({ ...page, contents: { bad: true } }).success, false);
  const tool = {
    id: "tool",
    title: "Tool",
    description: "Description",
    link: "https://example.org",
    image: null,
    sort: null,
  };
  assert.equal(ClimateToolSchema.safeParse(tool).success, true);
  for (const link of ["javascript:alert(1)", "data:text/html,test", "//example.org"])
    assert.equal(ClimateToolSchema.safeParse({ ...tool, link }).success, false);
  assert.deepEqual(TeamMemberSchema.parse({ id: "user", avatar: null, password: "hidden" }), {
    id: "user",
    first_name: null,
    last_name: null,
    bio: null,
    avatar: null,
    public_email: null,
  });
});

test("public query contracts reject repetition, injection, bad limits and invalid IDs", () => {
  const { queryText, queryChoice, queryLimit, queryIds } = load("server/utils/publicQuery.ts");
  for (const value of [null, ["name"], { bad: true }]) assert.throws(() => queryText(value), { statusCode: 400 });
  for (const value of ["0", "-2", "NaN", "1.5", "201"])
    assert.throws(() => queryLimit(value, 20, 200), { statusCode: 400 });
  assert.equal(queryLimit("-1", 20, 200, true), -1);
  assert.equal(queryLimit(undefined, 20, 200), 20);
  assert.throws(() => queryChoice("name] OR secret=true", ["name"]), { statusCode: 400 });
  assert.throws(() => queryIds("../secret"), { statusCode: 400 });
  assert.deepEqual(plain(queryIds("id,id,other")), ["id", "other"]);
});

test("contact and registration reject malformed JSON, limits, invalid coordinates and unknown fields", () => {
  const feedback = {
    title: " Subject ",
    type: "cooperation",
    content: "Message",
    name: "Name",
    contact: "person@example.org",
    altcha: "proof",
    mathChallenge: { token: "signed", answer: "20" },
  };
  assert.equal(FeedbackRequestSchema.parse(feedback).title, "Subject");
  for (const type of ["localteam", "localteam_join", "onboarding"])
    assert.equal(FeedbackRequestSchema.parse({ ...feedback, type }).type, "localteam");
  for (const type of [
    "legal",
    "inaccuracy",
    "bug",
    "suggestion",
    "cooperation",
    "other",
    "press",
    "onboarding",
    "localteam_join",
  ])
    assert.equal(FeedbackRequestSchema.safeParse({ ...feedback, type }).success, true, type);
  for (const body of [
    null,
    [],
    1,
    { title: 1 },
    { ...feedback, title: {} },
    { ...feedback, sendCopy: "yes" },
    { ...feedback, content: "a".repeat(5001) },
    { ...feedback, unexpected: true },
    { ...feedback, type: "press@example.org" },
    { ...feedback, recipient: "attacker@example.org" },
  ])
    assert.equal(FeedbackRequestSchema.safeParse(body).success, false);
  const registration = {
    mode: "create",
    firstName: "Ada",
    lastName: "Example",
    email: "person@example.org",
    ars: "080000000000",
    municipalityName: "City",
    altcha: "proof",
    mathChallenge: { token: "signed", answer: "20" },
  };
  assert.equal(RegistrationRequestSchema.safeParse(registration).success, true);
  for (const extra of [
    { ars: "../secret" },
    { population: Infinity },
    { organisation: "duplicate data" },
    { mode: "admin" },
    { phone: "0123" },
    { notifyMembers: "yes" },
    { localteam_id: "untrusted-team" },
    { firstName: "a".repeat(201) },
    { geolocation: { type: "Point", coordinates: [200, 95] } },
  ])
    assert.equal(RegistrationRequestSchema.safeParse({ ...registration, ...extra }).success, false);
});

const signupVerification = { altcha: "proof", mathChallenge: { token: "signed", answer: "20" } };
const newsletterProtection = {
  "../utils/abuseProtection": { abuseProtection: () => ({ hmacKey: "test-key", devMode: false }) },
  "../utils/verifyMathChallenge": {
    verifyMathChallenge(token: string, answer: string, key: string, purpose: string, devMode: boolean) {
      assert.deepEqual([key, purpose, devMode], ["test-key", "newsletter", false]);
      return token === "signed" && answer === "20";
    },
  },
  "../utils/verifyAltcha": {
    async verifyAltcha(proof: string, key: string, options: Row) {
      assert.equal(key, "test-key");
      assert.deepEqual(plain(options), { purpose: "newsletter", devMode: false });
      return proof === "proof";
    },
  },
};

test("newsletter and generic forms reject malformed list IDs, nested values and excessive field counts", () => {
  assert.equal(
    NewsletterRequestSchema.safeParse({ ...signupVerification, email: "person@example.org", listIds: [1, 2] }).success,
    true,
  );
  for (const listIds of [[1, "2"], [0], [], [Infinity], [1.2]])
    assert.equal(
      NewsletterRequestSchema.safeParse({ ...signupVerification, email: "person@example.org", listIds }).success,
      false,
    );
  const form = {
    formUuid: "form-uuid",
    entityType: "pages",
    entityUuid: "page-uuid",
    fields: [{ name: "name", label: "Name", type: "text", required: true }],
    values: { name: "Ada" },
    altcha: "proof",
    mathChallenge: { token: "signed", answer: "20" },
  };
  assert.equal(GenericFormRequestSchema.safeParse(form).success, true);
  assert.equal(GenericFormRequestSchema.safeParse({ ...form, values: { name: { nested: true } } }).success, false);
  assert.equal(
    GenericFormRequestSchema.safeParse({ ...form, fields: Array.from({ length: 51 }, () => form.fields[0]) }).success,
    false,
  );
});

test("candidate aliases and shared answers preserve election/question ownership, exact values and null clearing", () => {
  const municipality = { id: "city", slug: "city", name: "City", state: "Berlin" };
  assert.deepEqual(
    ElectionTeamSchema.parse({ id: "team", municipality_id: [municipality] }).municipality_id,
    municipality,
  );
  const question = "22222222-2222-4222-8222-222222222222";
  const state = { electionId: "election", answers: { [question]: 0 }, doubleWeighted: [question] };
  assert.ok(checkedWahlcheckState(state, "election", [question]));
  assert.equal(checkedWahlcheckState(state, "other-election", [question]), null);
  assert.equal(checkedWahlcheckState(state, "election", []), null);
  for (const answer of [-1, 5, 1.5, "4", true, {}])
    assert.equal(checkedWahlcheckState({ ...state, answers: { [question]: answer } }, "election", [question]), null);
  assert.ok(checkedWahlcheckState({ ...state, answers: { [question]: null } }, "election", [question]));
});

test("Wahlcheck resumes local steps and skips by question ID without changing the share contract", () => {
  const first = "b9c68a79-224a-4da2-8580-caa2326e69b4";
  const second = "ce6424b6-e405-4a05-bf2b-6eaa38d6dd2c";
  const old = { electionId: "one", answers: { [first]: 0 }, doubleWeighted: [first] };
  const draft = { ...old, questions: [first, second], skipped: [second], questionId: second, step: 1 };
  const restore = (value: unknown) => checkedWahlcheckSession(value, "one", [second, first]);
  assert.equal(restore(old)?.step, 1);
  assert.equal(restore(draft)?.questionIndex, 0);
  assert.deepEqual(restore(draft)?.skipped, [second]);
  assert.equal(restore({ ...draft, step: 2 })?.step, 2);
  assert.equal(restore({ ...draft, step: 3 })?.step, 3);
  assert.equal(checkedWahlcheckState(draft, "one", [first, second]), null);
  for (const patch of [
    { step: 4 },
    { step: 2, answers: {} },
    { electionId: "two" },
    { questions: [first] },
    { skipped: [first] },
    { questionId: "bad" },
  ])
    assert.equal(restore({ ...draft, ...patch }), null);
});

test("statistics normalize decimals and relations, preserve null and strip private fields", () => {
  const municipality = {
    id: "city",
    name: "City",
    slug: "city",
    status: "published",
    localteam_id: "team",
    privateToken: "secret",
  };
  const score = {
    id: "score",
    published: true,
    percentage_rated: "100",
    score_total: null,
    score_max: "100",
    score_points: "0",
    rank: null,
    score_agriculture: null,
    score_buildings: null,
    score_energy: null,
    score_industry: null,
    score_management: null,
    score_transport: null,
    municipality,
    catalog_version: { id: "catalog", name: "v1.0" },
  };
  const result = StatisticsSchema.parse({
    catalogVersion: score.catalog_version,
    municipalities: [municipality],
    scores: [score],
    measures: [],
    ratings: [],
  });
  assert.equal(result.scores[0].score_total, null);
  assert.equal(result.scores[0].score_points, 0);
  assert.equal(result.scores[0].percentage_rated, 100);
  assert.deepEqual(result.scores[0].municipality.localteam_id, { id: "team" });
  assert.doesNotMatch(JSON.stringify(result), /secret|privateToken/);
  assert.equal(
    StatisticsSchema.safeParse({ ...result, scores: [{ ...score, score_total: "invalid" }] }).success,
    false,
  );
});

test("collection summaries retain metadata and native chart vocabulary, rejecting unsupported shapes", () => {
  const summary = SummarySchema.parse({
    aggregate: { custom_metric: 12, metadata: { effective_date: "2026-10-01", license_name: "CC BY" } },
  });
  assert.ok(summary.aggregate);
  assert.equal(summary.aggregate.metadata?.license_name, "CC BY");
  assert.equal(summary.aggregate.custom_metric, 12);
  const collection = {
    id: "data",
    title: { "de-DE": "Daten" },
    description: {},
    render_elements: [{ plot_id: "plot", type: "altair", vegalite_spec: { width: { step: 20 }, title: ["A", "B"] } }],
  };
  assert.deepEqual(
    CollectionsResponseSchema.parse({ collections: [collection] }).collections[0].render_elements?.[0].vegalite_spec
      ?.width,
    { step: 20 },
  );
  assert.equal(
    CollectionsResponseSchema.safeParse({
      collections: [{ ...collection, render_elements: [{ plot_id: "plot", type: "unsupported" }] }],
    }).success,
    false,
  );
  assert.equal(SummarySchema.safeParse({ aggregate: { metadata: "invalid" } }).success, false);
});

test("collection summaries preserve cycling KPIs with null, omitted or populated metadata", () => {
  const kpi = {
    plot_id: "kpi-ratio" as const,
    type: "kpi" as const,
    field: "bicycle_infrastructure_ratio",
    is_percentage: true,
    thresholds: { darkgreen: 0.5 },
    vegalite_spec: null,
  };
  const source = {
    source: "OpenStreetMap",
    attribution: "© OpenStreetMap contributors",
    source_url: "https://www.openstreetmap.org/copyright",
    license_name: "ODbL",
  };
  const populated = {
    attribution: "Aggregate credits",
    attribution_url: "https://example.org/source",
    license_name: "CC BY",
    license_url: null,
    effective_date: "2026-10-01",
  };
  for (const metadata of [null, undefined, populated]) {
    const input = {
      aggregate: { bicycle_infrastructure_ratio: 0.28778, ...(metadata === undefined ? {} : { metadata }) },
      kpi_values: { "kpi-ratio": { raw_value: 0.28778, value: 0.28778, precision: 1 } },
    };
    const summary = SummarySchema.parse(input);
    assert.deepEqual(summary, input);
    assert.equal(kpiValueFromAggregate(kpi, summary.aggregate), 0.28778);
    const canonical = summary.kpi_values?.[kpi.plot_id];
    assert.ok(canonical);
    assert.equal(formatKpiValue(kpi, canonical.value, canonical.precision), "28,8 %");
    const localize = () => "";
    const credits = resolveDataAttribution({ summary: { ...summary, source_attributions: [source] } }, localize);
    assert.equal(credits[0]?.source, source.source);
    assert.equal(credits[0]?.sourceUrl, source.source_url);
    const fallback = resolveDataAttribution({ summary, collection: { source_attributions: [source] } }, localize);
    assert.deepEqual(fallback, credits);
    const aggregateCredits = resolveDataAttribution({ summary }, localize);
    assert.equal(aggregateCredits[0]?.source, metadata ? populated.attribution : undefined);
  }
});

test("collection summary metadata rejects malformed objects and non-object values", () => {
  for (const metadata of [
    "invalid",
    1,
    false,
    [],
    { attribution: 1 },
    { attribution_url: [] },
    { license_name: false },
    { license_url: {} },
    { effective_date: 2026 },
  ]) {
    assert.equal(SummarySchema.safeParse({ aggregate: { metadata } }).success, false);
  }
});

test("chart calculations compare common ratings and guard malformed payloads and PCA points", () => {
  const { wins, compared } = pairwiseDominance(
    [
      [0, 1, null],
      [1, 0, 0.5],
    ],
    3,
  );
  assert.equal(wins[0][1], 1);
  assert.equal(wins[1][0], 1);
  assert.equal(compared[0][2], 1);
  assert.equal(compared[1][2], 1);
  assert.equal(statisticsDatum({ datum: { sectorKey: "secret", bin_start: NaN } }), null);
  assert.equal(statisticsDatum({ datum: { sectorKey: "energy", bin_start: 0, bin_end: 5 } })?.bin_start, 0);
  assert.deepEqual(kMeans([], 2), []);
  assert.deepEqual(kMeans([{ x: Infinity, y: 0 }], 1), []);
  assert.deepEqual(
    kMeans(
      [
        { x: 1, y: 1 },
        { x: 1, y: 1 },
      ],
      1,
    ),
    [0, 0],
  );
  assert.equal(
    kMeans(
      [
        { x: 0, y: 0 },
        { x: 100, y: 100 },
      ],
      2,
    ).length,
    2,
  );
});

test("JSON project dates render correctly and malformed dates never render Invalid Date", () => {
  assert.equal(
    formatProjectDate("2026-10-01T12:00:00Z", "de-DE"),
    formatProjectDate(new Date("2026-10-01T12:00:00Z"), "de-DE"),
  );
  for (const value of [null, undefined, "", "invalid"]) assert.equal(formatProjectDate(value, "de-DE"), "");
});

test("search rejects filter injection before transport and strips HTML except highlight marks", async () => {
  let options: Row = {};
  let calls = 0;
  const readiness = { ready: true };
  const searchSdk = { readItems: (collection: string, query: Row) => ({ collection, query }) };
  const extract = load("server/utils/extractContent.ts", {
    "../../shared/searchDocumentContent.ts": searchDocumentContent,
    "../../shared/publicRoutes.ts": { PUBLIC_NUXT_ROUTES },
    "../../shared/staticSearchMessages.ts": { staticSearchMessages },
  });
  const sources = load("server/utils/searchSources.ts", {
    "../../shared/organisationTeamKeys.ts": { ORGANISATION_TEAM_KEY },
    "@directus/sdk": searchSdk,
    "./extractContent": extract,
    "../../shared/staticSearchMessages.ts": { staticSearchMessages },
  });
  const wahlcheck = load("server/utils/wahlcheckRoute.ts", { "@directus/sdk": searchSdk });
  const liveVisibility = load("server/utils/searchVisibility.ts", {
    "@directus/sdk": { readItems: (collection: string, query: Row) => ({ collection, query }) },
    "./extractContent": extract,
    "./searchSources": sources,
    "./wahlcheckRoute": wahlcheck,
  });
  const route = load(
    "server/api/content-search.get.ts",
    {
      "../utils/searchVisibility": liveVisibility,
      "../utils/searchReconciliation": { searchReadiness: readiness },
      "../utils/directusServerClient": {
        createDirectusServerClient: () => ({ request: async () => [{ slug: "example", status: "published" }] }),
      },
    },
    {
      getMeilisearch: () => ({
        index: () => ({
          search: async (_q: string, opts: Row) => {
            options = opts;
            calls++;
            return {
              hits: [
                {
                  id: "article_example",
                  type: "article",
                  title: "Title",
                  url: "/projects/example",
                  _formatted: {
                    title: "<mark>Safe</mark><img src=x onerror=alert(1)>",
                    text: "<script>alert(1)</script>Text",
                  },
                },
              ],
            };
          },
        }),
      }),
    },
  ).default;
  for (const query of [
    { q: "test", types: 'article" OR id != 0' },
    { q: ["a", "b"] },
    { q: "test", limit: "-1" },
    { q: "test", types: ["article", "page"] },
  ])
    await assert.rejects(() => route({ query }), { statusCode: 400 });
  assert.equal(calls, 0);
  const result = await route({ query: { q: "test", types: "article,page", limit: "10" } });
  assert.equal(options.filter, 'type IN ["article", "page"]');
  assert.equal(result.hits[0].title, "<mark>Safe</mark>");
  assert.equal(result.hits[0].excerpt, "Text");
  readiness.ready = false;
  await assert.rejects(() => route({ query: { q: "test" } }), { statusCode: 503 });
  assert.equal(calls, 1);
});

test("news detail enforces publication and projects private metadata", async () => {
  const commands: Row[] = [];
  const client = {
    request: async (cmd: Row) => {
      commands.push(cmd);
      return [
        {
          id: "news",
          slug: "news",
          title: "News",
          status: "published",
          is_tour_redirect: false,
          image: null,
          tour_stop: null,
          report_event: null,
          access_token: "hidden",
        },
      ];
    },
  };
  const route = load("server/api/public/news/[slug].get.ts", {
    "@directus/sdk": { readItems: (collection: string, query: Row) => ({ collection, query }) },
    "../../../utils/directusServerClient": { createDirectusServerClient: () => client },
  }).default;
  const response = await route({ params: { slug: "news" } });
  assert.equal(commands[0].query.filter.status._eq, "published");
  assert.doesNotMatch(JSON.stringify(response), /hidden|access_token/);
});

test("CAPTCHA signs expiry/purpose, accepts native widget payloads and blocks replay variants", async () => {
  const used = new Set<string>();
  const { verifyAltcha } = load("server/utils/verifyAltcha.ts", {
    "./protectionRedis": {
      withProtectionRedis: async (operation: (redis: Row) => Promise<unknown>) =>
        operation({
          set: async (key: string) => {
            if (used.has(key)) return null;
            used.add(key);
            return "OK";
          },
        }),
    },
  });
  const secret = "unit-test-secret";
  const expiresAt = Date.now() + 600000;
  const salt = "0123456789abcdef01234567?expires=" + expiresAt + "&purpose=contact";
  const challenge = createHash("sha256")
    .update(salt + "7")
    .digest("hex");
  const signature = createHmac("sha256", secret).update(challenge).digest("hex");
  const proof = { algorithm: "SHA-256", challenge, signature, salt, number: 7 };
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64");
  assert.equal(await verifyAltcha(encode(proof), secret, { purpose: "contact" }), true);
  assert.equal(await verifyAltcha(encode(proof), secret, { purpose: "contact" }), false);
  for (const changed of [
    { algorithm: "SHA-512" },
    { algorithm: "replay" },
    { salt: salt.replace("contact", "register") },
    { salt: salt.replace(String(expiresAt), String(expiresAt + 600000)) },
    { expires_at: expiresAt + 1 },
    { purpose: "register" },
  ])
    assert.equal(await verifyAltcha(encode({ ...proof, ...changed }), secret, { purpose: "contact" }), false);
  assert.equal(await verifyAltcha(encode(proof), secret, { purpose: "register" }), false);
  assert.equal(await verifyAltcha(encode({ dev: true }), secret), false);
  assert.equal(await verifyAltcha(encode({ dev: true }), secret, { devMode: true }), false);
  assert.equal(await verifyAltcha(encode({ dev: true }), "dev-secret-change-in-production", { devMode: true }), true);
  const expiredSalt = "0123456789abcdef01234567?expires=" + (Date.now() - 1) + "&purpose=contact";
  const expiredChallenge = createHash("sha256")
    .update(expiredSalt + "7")
    .digest("hex");
  const expired = {
    ...proof,
    salt: expiredSalt,
    challenge: expiredChallenge,
    signature: createHmac("sha256", secret).update(expiredChallenge).digest("hex"),
  };
  assert.equal(
    await verifyAltcha(encode({ ...expired, expires_at: expiresAt }), secret, { purpose: "contact" }),
    false,
  );
});

test("municipality projects apply publication, municipality, sort and bounded limit at the CMS boundary", async () => {
  const commands: Row[] = [];
  const handler = load("server/api/public/articles.get.ts", {
    "@directus/sdk": { readItems: (collection: string, query: Row) => ({ collection, query }) },
    "../../utils/directusServerClient": {
      createDirectusServerClient: () => ({
        request: async (command: Row) => {
          commands.push(plain(command));
          return [];
        },
      }),
    },
  }).default;
  assert.deepEqual(plain(await handler({ query: { municipality: "City", limit: "5", sort: "-date_created" } })), {
    articles: [],
  });
  assert.deepEqual(commands[0].query.filter, { status: { _eq: "published" }, municipality_name: { _eq: "City" } });
  assert.equal(commands[0].query.limit, 5);
  assert.deepEqual(commands[0].query.sort, ["-date_created"]);
  for (const query of [{ municipality: ["City"] }, { limit: "0" }, { limit: "501" }, { sort: "secret" }])
    await assert.rejects(handler({ query }), { statusCode: 400 });
  assert.equal(commands.length, 1);
});

test("newsletter responses and PDF requests validate nested records and bound input", () => {
  const list = { id: 1, name: "News", description: null, type: "public" };
  assert.equal(NewsletterListsSchema.safeParse({ data: { results: [list] } }).success, true);
  for (const value of [null, { data: { results: {} } }, { data: { results: [{ ...list, id: "1" }] } }])
    assert.equal(NewsletterListsSchema.safeParse(value).success, false);
  assert.equal(MunicipalityPdfRequestSchema.safeParse({ catalogVersion: "v2026" }).success, true);
  assert.equal(MunicipalityPdfRequestSchema.safeParse({ catalogVersion: "v2026", slug: "city" }).success, true);
  assert.equal(MunicipalityPdfRequestSchema.safeParse({ catalogVersion: "v2026", slug: {} }).success, false);
  assert.equal(MunicipalityPdfRequestSchema.safeParse({ catalogVersion: "v2026", includeSectors: true }).success, true);
  assert.equal(
    ElectionPdfRequestSchema.safeParse({
      catalogVersion: "v2026",
      municipalitySlug: "city",
      measures: [],
      includeSectors: true,
    }).success,
    false,
  );
  for (const value of [
    null,
    { catalogVersion: {} },
    { catalogVersion: "../secret" },
    { catalogVersion: "." },
    { catalogVersion: ".." },
    { catalogVersion: "v2026", includeSectors: "true" },
  ])
    assert.equal(MunicipalityPdfRequestSchema.safeParse(value).success, false);
  assert.equal(
    ElectionPdfRequestSchema.safeParse({ catalogVersion: "v2026", municipalitySlug: "city", measures: [] }).success,
    true,
  );
  for (const measures of [[{}], Array.from({ length: 101 }, () => ({})), "bad"])
    assert.equal(
      ElectionPdfRequestSchema.safeParse({ catalogVersion: "v2026", municipalitySlug: "city", measures }).success,
      false,
    );
});

test("Nettetal has a single SLZ entry and separate display ARS, even for old and suffixed links", async () => {
  const area = { prefix: "Gemeinschaftsfreie Gemeinde", name: "Nettetal", ars: "051660016000", level: 5 };
  const requests: string[] = [];
  const lookup = load(
    "server/api/area-by-slug.get.ts",
    {},
    {
      fetchStadtlandzahl: async (path: string) => {
        requests.push(path);
        return area;
      },
    },
  ).default;
  const slug = "gemeinschaftsfreie-gemeinde_nettetal";
  assert.equal((await lookup({ query: { slug } })).municipalityArs, undefined);
  for (const key of [area.ars, "051660016016", slug + "--051660016016"]) {
    const result = await lookup({ query: { slug: key, municipalityArs: "true" } });
    assert.equal(result.ars, area.ars);
    assert.equal(result.municipalityArs, "051660016016");
  }
  assert.deepEqual(
    requests,
    [slug, area.ars, area.ars, slug + "--" + area.ars].map((id) => `/api/areas/${id}/`),
  );
});

test("administrative proxies reject repeated queries and malformed upstream areas without exposing arbitrary fields", async () => {
  const area = {
    ars: "08000",
    name: "City",
    prefix: "City",
    level: 6,
    geo_center: { type: "Point", coordinates: [8, 48] },
    secret: "private",
  };
  const children = load(
    "server/api/area-children.get.ts",
    {},
    { fetchStadtlandzahl: async () => ({ results: [area] }) },
  ).default;
  const result = plain(await children({ query: { level: "6", arsPrefix: "08" } }));
  assert.equal(result.length, 1);
  assert.equal("secret" in result[0], false);
  assert.equal("geoArea" in result[0], false);
  await assert.rejects(children({ query: { level: ["6"] } }), { statusCode: 400 });
  await assert.rejects(children({ query: { level: "6", arsPrefix: "08x" } }), { statusCode: 400 });
  const invalid = load(
    "server/api/area-children.get.ts",
    {},
    { fetchStadtlandzahl: async () => ({ results: [{ ...area, name: {} }] }) },
  ).default;
  assert.deepEqual(plain(await invalid({ query: { level: "6" } })), []);
  for (const route of ["area-nearby", "area-ancestors"]) {
    const handler = load(
      "server/api/" + route + ".get.ts",
      {},
      { fetchStadtlandzahl: async () => ({ areas: [], ancestors: [] }) },
    ).default;
    await assert.rejects(handler({ query: { ars: ["08"] } }), { statusCode: 400 });
    await assert.rejects(handler({ query: { ars: "../secret" } }), { statusCode: 400 });
  }
});

test("newsletter rejects missing or invalid verification before list lookup or subscription", async () => {
  const handler = load("server/api/newsletter-subscribe.post.ts", newsletterProtection, {
    readRequestBody: async (event: Row) => event.body,
    useRuntimeConfig: () => assert.fail("Unverified signup reached provider configuration"),
    $fetch: async () => assert.fail("Unverified signup reached a service"),
  }).default;
  const email = "person@example.org";
  for (const fields of [{}, { altcha: "proof" }, { mathChallenge: signupVerification.mathChallenge }]) {
    await assert.rejects(handler({ body: { email, ...fields } }), { statusCode: 400 });
  }
  for (const fields of [
    { altcha: "wrong" },
    { mathChallenge: { token: "signed", answer: "0" } },
    { mathChallenge: { token: "contact", answer: "20" } },
  ]) {
    await assert.rejects(handler({ body: { email, ...signupVerification, ...fields } }), { statusCode: 403 });
  }
});

test("newsletter selection never permits client-requested private lists, including the configured default", async () => {
  let writes = 0;
  const handler = load("server/api/newsletter-subscribe.post.ts", newsletterProtection, {
    useRuntimeConfig: () => ({
      listmonkEndpoint: "https://newsletter.example",
      directusServerUrl: "https://cms.example/",
      directusFrontendServerToken: "private-server",
      listmonkApiUsername: "user",
      listmonkApiToken: "secret",
      listmonkListId: "2",
    }),
    readRequestBody: async (event: Row) => event.body,
    $fetch: async (url: string) => {
      if (url.endsWith("/api/lists"))
        return {
          data: {
            results: [
              { id: 1, uuid: "public-id", type: "public" },
              { id: 2, uuid: "private-id", type: "private" },
            ],
          },
        };
      writes++;
      return { success: true };
    },
  }).default;
  for (const listIds of [[2], [1, 2], [3]])
    await assert.rejects(handler({ body: { ...signupVerification, email: "person@example.org", listIds } }), {
      statusCode: 400,
    });
  assert.equal(writes, 0);
  assert.equal(
    (await handler({ body: { ...signupVerification, email: "person@example.org", listIds: [1] } })).success,
    true,
  );
  assert.equal((await handler({ body: { ...signupVerification, email: "person@example.org" } })).success, true);
  assert.equal(writes, 2);
});

test("default signup without provider credentials can request only guarded simulation", async () => {
  const requests: Row[] = [];
  const handler = load("server/api/newsletter-subscribe.post.ts", newsletterProtection, {
    useRuntimeConfig: () => ({
      directusServerUrl: "https://cms.example",
      directusFrontendServerToken: "private-server",
    }),
    readRequestBody: async (event: Row) => event.body,
    $fetch: async (url: string, options: Row) => {
      assert.equal(url, "https://cms.example/consent/newsletter/website");
      requests.push(plain(options.body));
      return { success: true };
    },
  }).default;
  const email = "person@example.org";
  await handler({ body: { ...signupVerification, email } });
  await assert.rejects(handler({ body: { ...signupVerification, email, listIds: [2] } }), { statusCode: 503 });
  assert.deepEqual(requests, [{ email, listUuids: [], useDefault: true }]);
});

test("newsletter normalizes provider URLs, validates acknowledgement and hides provider failures", async () => {
  let response: unknown = { success: true };
  let defaultListId = "1";
  let rejectLookup = false;
  const requests: Row[] = [];
  const handler = load("server/api/newsletter-subscribe.post.ts", newsletterProtection, {
    useRuntimeConfig: () => ({
      listmonkEndpoint: "https://newsletter.example/",
      directusServerUrl: "https://cms.example/",
      directusFrontendServerToken: "private-server",
      listmonkApiUsername: "user",
      listmonkApiToken: "secret",
      listmonkListId: defaultListId,
    }),
    readRequestBody: async (event: Row) => event.body,
    $fetch: async (url: string, options: Row) => {
      if (rejectLookup) throw Object.assign(new Error("private-provider-detail"), { statusCode: 400 });
      assert.ok(!url.includes("example//"));
      assert.equal(options.redirect, "error");
      if (url.endsWith("/api/lists")) {
        assert.equal(options.timeout, 10_000);
        assert.match(options.headers.Authorization, /^Basic /);
        assert.equal(options.body, undefined);
      } else {
        assert.equal(url, "https://cms.example/consent/newsletter/website");
        assert.equal(options.timeout, 45_000);
        assert.equal(options.retry, 0);
      }
      if (url.endsWith("/api/lists")) return { data: { results: [{ id: 1, uuid: "public-id", type: "public" }] } };
      requests.push(options);
      if (response instanceof Error) throw response;
      return response;
    },
  }).default;
  const event = { body: { ...signupVerification, email: "person@example.org" } };
  assert.equal((await handler(event)).success, true);
  assert.deepEqual(plain(requests[0]!.body), {
    email: "person@example.org",
    listUuids: ["public-id"],
    useDefault: true,
  });
  assert.equal(requests[0]!.headers.Authorization, "Bearer private-server");
  assert.deepEqual(plain(await handler(event)), { success: true, alreadySubscribed: false });
  for (const value of [
    { success: false },
    { data: { has_optin: true } },
    { data: true },
    { data: { has_optin: false } },
    { data: false },
    { data: {} },
    { data: { has_optin: "true" } },
    {},
    Object.assign(new Error("private-provider-detail"), { status: 500 }),
  ]) {
    response = value;
    await assert.rejects(
      handler(event),
      (error: Row) => error.statusCode === 502 && !error.message.includes("private-provider-detail"),
    );
  }
  for (const status of [400, 422]) {
    response = Object.assign(new Error("private-provider-detail"), { status });
    await assert.rejects(
      handler(event),
      (error: Row) =>
        error.statusCode === 422 &&
        !error.message.includes("private-provider-detail") &&
        newsletterErrorKey(error) === "newsletter.check_input",
    );
  }
  for (const status of [403, 404, 503]) {
    response = Object.assign(new Error("unavailable"), { status });
    await assert.rejects(
      handler(event),
      (error: Row) => error.statusCode === 503 && newsletterErrorKey(error) === "newsletter.unavailable",
    );
  }
  rejectLookup = true;
  await assert.rejects(
    handler(event),
    (error: Row) =>
      error.statusCode === 502 &&
      !error.message.includes("private-provider-detail") &&
      newsletterErrorKey(error) === "newsletter.subscribe_failed",
  );
  rejectLookup = false;
  response = Object.assign(new Error("rate limited"), { status: 429 });
  await assert.rejects(handler(event), { statusCode: 429 });
  defaultListId = "invalid";
  await assert.rejects(handler(event), { statusCode: 503 });
});

test("catalogue PDF accepts only a catalogue ID and forwards no caller content or ratings", async () => {
  const catalogId = "11111111-1111-4111-8111-111111111111";
  const calls: Row[] = [];
  let allowed = true;
  let output = "%PDF-fixture";
  let upstream = 200;
  let visible = true;
  let available = true;
  const handler = load(
    "server/api/pdf/measure-catalog.post.ts",
    {
      "./municipalityPageData": {
        readPublicCatalogs: async () => {
          assert.equal(upstream, 404);
          if (!available) throw new Error("private-cms-detail");
          return visible ? [{ id: catalogId }] : [];
        },
      },
      "#imports": {
        useRuntimeConfig: () => ({ directusServerUrl: "https://cms.example", directusFrontendServerToken: "secret" }),
      },
      "../../utils/rateLimit": {
        rateLimit: async (_event: unknown, key: string) => {
          assert.equal(key, "measure-catalog-pdf");
          return allowed;
        },
      },
    },
    {
      fetch: async (url: string, options: Row) => {
        calls.push({ url, options });
        if (!upstream) throw new Error("private-network-detail");
        return new Response(output, { status: upstream });
      },
    },
  ).default;
  for (const body of [{}, { catalogId: "../other" }, { catalogId, slug: "city" }, { catalogId, ratings: [] }])
    await assert.rejects(handler({ body }), { statusCode: 400 });
  assert.equal(calls.length, 0);
  const pdf = await handler({ body: { request: JSON.stringify({ catalogId }) } });
  assert.equal(pdf.toString(), output);
  assert.equal(calls[0].url, `https://cms.example/pdf-service/measure-catalog/${catalogId}`);
  assert.equal(calls[0].options.body, "{}");
  assert.equal(calls[0].options.headers.Authorization, "Bearer secret");
  assert.equal(calls[0].options.redirect, "error");
  output = "internal error page";
  await assert.rejects(handler({ body: { catalogId } }), { statusCode: 502 });
  allowed = false;
  await assert.rejects(handler({ body: { catalogId } }), { statusCode: 429 });
  assert.equal(calls.length, 2);
  allowed = true;
  for (upstream of [0, 401, 403, 404]) {
    await assert.rejects(handler({ body: { catalogId } }), { statusCode: 502 });
  }
  visible = false;
  await assert.rejects(handler({ body: { catalogId } }), { statusCode: 404, message: "Catalogue not found" });
  available = false;
  await assert.rejects(handler({ body: { catalogId } }), { statusCode: 503 });
});

test("catalogue PDF links default to the current catalogue and keep explicit versions on reload", async () => {
  const current = "11111111-1111-4111-8111-111111111111";
  const older = "22222222-2222-4222-8222-222222222222";
  let allowed = true;
  let lookups = 0;
  const handler = load("server/api/pdf/measure-catalog.get.ts", {
    "../../utils/rateLimit": {
      rateLimit: async (_event: unknown, key: string) => {
        assert.equal(key, "measure-catalog-pdf");
        return allowed;
      },
    },
    "../../utils/municipalityPageData": {
      readPublicCatalogs: async () => {
        lookups++;
        return [{ id: current }];
      },
      catalogForRequest: (catalogs: Row[], name: unknown, preview: boolean) => {
        assert.equal(name, undefined);
        assert.equal(preview, false);
        return catalogs[0];
      },
    },
    "../../utils/measureCatalogPdf": { measureCatalogPdf: (_event: unknown, id: string) => id },
  }).default;
  assert.equal(await handler({}), current);
  assert.equal(await handler({ query: { catalogId: older } }), older);
  for (const query of [
    { catalogId: [current, older] },
    { catalogId: "bad" },
    { preview: "token" },
    { catalogId: older, request: "{}" },
  ]) {
    await assert.rejects(handler({ query }), { statusCode: 400 });
  }
  allowed = false;
  await assert.rejects(handler({}), { statusCode: 429 });
  assert.equal(lookups, 1);
});

test("municipality PDF links match public profile defaults and preserve explicit sector and version choices", async () => {
  let allowed = true;
  let published = true;
  let lookups = 0;
  const reports: Row[] = [];
  const handler = load("server/api/pdf/municipality/[slug].get.ts", {
    "../../../utils/rateLimit": {
      rateLimit: async (_event: unknown, key: string) => {
        assert.equal(key, "municipality-pdf");
        return allowed;
      },
    },
    "../../../utils/directusServerClient": { createDirectusServerClient: () => ({}) },
    "../../../utils/municipalityPageData": {
      resolveMunicipalityAssessment: async (_client: unknown, slug: string, ...args: unknown[]) => {
        lookups++;
        assert.equal(slug, "city");
        assert.equal(args.length, 0);
        return published ? { score: {}, municipality: { slug }, selectedCatalogVersion: { name: "beta" } } : {};
      },
    },
    "../../../utils/pdfService": {
      proxyPdf: (_event: unknown, path: string, body: unknown) => reports.push(plain({ path, body })),
    },
  }).default;
  const call = (query: Row = {}, slug = "city") => handler({ params: { slug }, query });
  await call();
  await call({ catalogVersion: "v1.0", includeSectors: "true" });
  await call({ catalogVersion: "v1.0", includeSectors: "false" });
  assert.deepEqual(reports, [
    { path: "municipality/city/beta", body: { slug: "city", includeSectors: false } },
    { path: "municipality/city/v1.0", body: { slug: "city", includeSectors: true } },
    { path: "municipality/city/v1.0", body: { slug: "city", includeSectors: false } },
  ]);
  assert.equal(lookups, 1);
  published = false;
  await assert.rejects(call(), { statusCode: 404 });
  await assert.rejects(call({}, "../other"), { statusCode: 400 });
  for (const query of [
    { catalogVersion: ".." },
    { catalogVersion: ["v1.0", "beta"] },
    { includeSectors: "1" },
    { slug: "other" },
    { previewToken: "secret" },
    { request: "{}" },
  ]) {
    await assert.rejects(call(query), { statusCode: 400 });
  }
  allowed = false;
  await assert.rejects(call(), { statusCode: 429 });
  assert.equal(lookups, 2);
  assert.equal(reports.length, 3);
});

test("PDF proxy accepts legacy redundant slug, rejects mismatches and never reflects upstream errors", async () => {
  let writes = 0;
  let upstreamOk = true;
  const handler = load(
    "server/api/pdf/municipality/[slug].post.ts",
    {
      "#imports": {
        useRuntimeConfig: () => ({ directusServerUrl: "https://cms.example", directusFrontendServerToken: "secret" }),
      },
    },
    {
      fetch: async () => {
        writes++;
        return {
          ok: upstreamOk,
          status: 502,
          headers: { get: () => null },
          text: async () => "private-upstream-body",
          arrayBuffer: async () => new TextEncoder().encode("%PDF-fixture").buffer,
        };
      },
      TextEncoder,
    },
  ).default;
  const response = await handler({ params: { slug: "city" }, body: { slug: "city", catalogVersion: "v2026" } });
  assert.equal(response.toString(), "%PDF-fixture");
  await assert.rejects(handler({ params: { slug: "city" }, body: { slug: "other", catalogVersion: "v2026" } }), {
    statusCode: 400,
  });
  const formResponse = await handler({
    params: { slug: "city" },
    body: { request: JSON.stringify({ slug: "city", catalogVersion: "v2026" }) },
  });
  assert.equal(formResponse.toString(), "%PDF-fixture");
  assert.equal(writes, 2);
  upstreamOk = false;
  await assert.rejects(
    handler({ params: { slug: "city" }, body: { catalogVersion: "v2026" } }),
    (error: Error) => !error.message.includes("private-upstream-body") && error.message === "PDF generation failed",
  );
});

test("news metadata uses the authenticated editor client and checked draft reads rather than an anonymous write route", async () => {
  const commands: Row[] = [];
  let authenticated = true;
  const client = {
    request: async (command: Row) => {
      commands.push(plain(command));
      if (command.operation === "read")
        return [
          {
            id: "news",
            slug: "draft",
            title: "Draft",
            status: "draft",
            is_tour_redirect: false,
            image: null,
            tour_stop: null,
            report_event: null,
            access_token: "private",
          },
        ];
      return {};
    },
  };
  const { useNewsEditor } = load("composables/useNewsEditor.ts", {
    "@directus/sdk": {
      readItems: (collection: string, query: Row) => ({ operation: "read", collection, query }),
      createItem: (collection: string, body: Row) => ({ operation: "create", collection, body }),
      updateItem: (collection: string, id: string, body: Row) => ({ operation: "update", collection, id, body }),
    },
    "~/composables/useAuth": {
      useAuth: () => ({
        getAuthenticatedClient: () => {
          if (!authenticated) throw new Error("Not authenticated");
          return client;
        },
      }),
    },
  });
  const editor = useNewsEditor();
  const draft = await editor.detail("draft");
  assert.equal(draft.status, "draft");
  assert.equal("access_token" in draft, false);
  const metadata = { title: "Edited", teaser: null, author: null, date_published: null, status: "draft", image: null };
  await editor.save("news", metadata);
  assert.deepEqual(commands[1], { operation: "update", collection: "news_items", id: "news", body: metadata });
  authenticated = false;
  await assert.rejects(editor.save("news", metadata), /Not authenticated/);
  assert.equal(commands.length, 2);
});

test("CMS page paths reserve workflows and details, and allow nested pages and explicit landing overrides", () => {
  for (const slug of [
    "spenden",
    "index",
    "campaign/summer",
    "elections/wahlcheck",
    "register_localteam",
    "projects/submit",
  ])
    assert.ok(isPageSlug(slug), slug);
  for (const slug of [
    "",
    "/jobs",
    "a//b",
    "../map",
    "foo%2Fbar",
    "data/a",
    "news/private",
    "backend",
    "api/public/pages",
    "embed/wahlcheck/test",
    "elections/thesen/secret",
    "feedback",
    "tools?x=1",
    "spenden-statt-schenken",
  ])
    assert.ok(!isPageSlug(slug), slug);
  for (const mode of pageModes) {
    assert.equal(pagePlacement("new/page", mode, true).showCoded, false);
    assert.equal(pagePlacement("tools", mode, true).showCms, mode !== "standard");
    assert.equal(pagePlacement("projects/submit", mode, true).showCoded, mode !== "replace");
    assert.equal(pagePlacement("tools", mode, true).codedFirst, mode === "append");
    assert.equal(pagePlacement("map", mode, false).showCoded, true);
  }
  assert.ok(
    !ContentPageSchema.safeParse({ id: "id", slug: "map", name: "Map", status: "published", render_mode: "bogus" })
      .success,
  );
});
test("collection summaries require explicit no-data evidence and keep partial aggregates", () => {
  for (const reason of ["area_outside_published_cohort", "invalid-osm-vegetation-geometry"]) {
    const result = SummarySchema.parse({ status: "no_data", reason, aggregate: null, kpi_values: {} });
    assert.equal(result.aggregate, null);
    assert.deepEqual(
      resolveDataAttribution({ summary: result }, () => ""),
      [],
    );
  }
  for (const invalid of [
    { aggregate: null },
    { status: "no_data", aggregate: null },
    { status: "no_data", reason: "x", aggregate: {} },
    { status: "unavailable", aggregate: null },
  ])
    assert.equal(SummarySchema.safeParse(invalid).success, false);
  assert.equal(SummarySchema.parse({ aggregate: { count: 0 }, child_distribution: null }).aggregate?.count, 0);
});

test("feedback accepts screenshots only for bugs and suggestions and stores only re-encoded JPEG pixels", async () => {
  const { normalizeFeedbackScreenshot } = await import("../../../src/frontend/server/utils/feedbackScreenshot.js");
  const sharp = frontend("sharp") as typeof import("../../../src/frontend/node_modules/sharp/dist/index.cjs");
  const pixels = { create: { width: 2, height: 2, channels: 3 as const, background: "red" } };
  const jpeg = await sharp(pixels)
    .withExif({ IFD0: { Artist: "private-name" } })
    .jpeg()
    .toBuffer();
  const screenshot = Buffer.concat([jpeg, Buffer.from("private-trailer")]).toString("base64");
  const submission = {
    screenshot,
    title: "Test",
    name: "Test",
    contact: "test@example.org",
    content: "Details",
    altcha: "proof",
    mathChallenge: { token: "challenge", answer: "1" },
  };
  for (const type of ["bug", "suggestion", "privacy_request", "localteam_join", "press"]) {
    assert.equal(
      FeedbackRequestSchema.safeParse({ ...submission, type }).success,
      ["bug", "suggestion"].includes(type),
    );
  }
  assert(!FeedbackRequestSchema.safeParse({ ...submission, type: "bug", screenshot: "a".repeat(700001) }).success);
  const normalized = await normalizeFeedbackScreenshot(screenshot);
  assert(normalized);
  const bytes = Buffer.from(normalized, "base64");
  assert.equal((await sharp(bytes).metadata()).exif, undefined);
  assert(!bytes.includes("private-trailer"));
  for (const invalid of [
    "",
    "/9j/AAAA",
    screenshot + "!",
    Buffer.from("<svg/>").toString("base64"),
    (
      await sharp({ create: { ...pixels.create, width: 1601 } })
        .jpeg()
        .toBuffer()
    ).toString("base64"),
  ]) {
    assert.equal(await normalizeFeedbackScreenshot(invalid), null);
  }
});

test("contact screenshots only write the restricted feedback item and never create a file or return an asset URL", async () => {
  // A folderless Directus upload would automatically publish the image. Observe the SDK's actual HTTP requests.
  const sdk = frontend("@directus/sdk");
  const calls: { method: string; path: string; body: Row }[] = [];
  const fetch = async (url: URL, init: RequestInit) => {
    calls.push({ method: init.method!, path: new URL(url).pathname, body: JSON.parse(String(init.body)) });
    return Response.json({ data: { id: 123 } });
  };
  const submit = load(
    "server/api/submit-feedback.post.ts",
    {
      "@directus/sdk": { ...sdk, createDirectus: (url: string) => sdk.createDirectus(url, { globals: { fetch } }) },
      "../utils/abuseProtection": { abuseProtection: () => ({ hmacKey: "test-key", devMode: false }) },
      "../utils/verifyAltcha": { verifyAltcha: async () => true },
      "../utils/verifyMathChallenge": { verifyMathChallenge: () => true },
      "../utils/mailRouting": { resolveMailRecipient },
      "../utils/feedbackScreenshot": { normalizeFeedbackScreenshot: async () => "sanitized-jpeg" },
    },
    {
      useRuntimeConfig: () => ({ directusServerUrl: "https://cms.invalid", directusAdminToken: "test-token" }),
      readRequestBody: h3.readBody,
    },
  ).default;
  for (const type of ["bug", "suggestion"]) {
    const body = {
      type,
      title: "Private report",
      content: "Details",
      name: "Reporter",
      contact: "reporter@example.org",
      screenshot: "original-image",
      altcha: "proof",
      mathChallenge: { token: "challenge", answer: "1" },
    };
    calls.length = 0;
    assert.deepEqual(plain(await submit({ body })), { success: true });
    assert.deepEqual(
      calls.map(({ method, path }) => [method, path]),
      [["POST", "/items/feedback"]],
    );
    assert.equal(calls[0]!.body.screenshot, "sanitized-jpeg");
    assert(!JSON.stringify(calls).includes(body.screenshot));
    await assert.rejects(submit({ body: { ...body, folder: "public" } }), { statusCode: 400 });
    assert.equal(calls.length, 1);
  }
});

test("detail strips only replace confirmed absent products, preserving zeros and missing connection records", async () => {
  const { hasNoProductData } = await import("../../../src/frontend/utils/dataProducts.js");
  const regional = "regional-transport-score";
  assert.equal(
    hasNoProductData("green", SummarySchema.parse({ status: "no_data", reason: "outside_cohort", aggregate: null })),
    true,
  );
  assert.equal(
    hasNoProductData(regional, { aggregate: { connection_count: 0, mean_travel_time_minutes: null } }),
    true,
  );
  assert.equal(
    hasNoProductData(regional, { aggregate: { connection_count: 3, mean_travel_time_minutes: null } }),
    false,
  );
  assert.equal(hasNoProductData(regional, { aggregate: { connection_count: 1, mean_travel_time_minutes: 0 } }), false);
  assert.equal(hasNoProductData("green", { aggregate: { count: 0 } }), false);
  assert.equal(hasNoProductData("green", null), false);
});

test("simultaneous founding with the two Nettetal keys provisions just one team in the Directus transaction", async () => {
  await checkConcurrentRegistration(false);
  await checkConcurrentRegistration(true);
});

async function checkConcurrentRegistration(provided: boolean) {
  const keys = ["051660016000", provided ? "051660016099" : "051660016016"];
  const rows: { ars: string; localteam_id: string }[] = [];
  const locks = new Map<string, Promise<void>>();
  const teamLocks: string[] = [];
  let users = 0;
  let register!: (req: unknown, res: unknown) => Promise<number>;
  const router = {
    post(_path: string, handler: typeof register) {
      register = handler;
    },
  };
  const context = {
    getSchema: async () => ({}),
    logger: { info() {}, error() {} },
    emitter: { emitAction() {} },
    database: {
      async transaction(work: (db: unknown) => Promise<unknown>) {
        const release: (() => void)[] = [];
        const db = Object.assign(
          () => ({
            select() {
              return this;
            },
            whereIn(column: string, selected: string[]) {
              assert.equal(column, "ars");
              assert.deepEqual(selected, keys);
              return { forUpdate: async () => rows.filter((row) => selected.includes(row.ars)) };
            },
          }),
          {
            async raw(sql: string, [scope, key]: [string, string]) {
              assert.match(sql, /pg_advisory_xact_lock/);
              if (scope !== "localteam-registration") return;
              teamLocks.push(key);
              const prior = locks.get(key);
              locks.set(key, new Promise<void>((unlock) => release.push(unlock)));
              await prior;
            },
          },
        );
        try {
          return await work(db);
        } finally {
          for (const unlock of release) unlock();
        }
      },
    },
    services: {
      UsersService: class {
        async getUserByEmail() {
          return null;
        }
        async createOne() {
          return String(++users);
        }
      },
      RolesService: class {
        async readByQuery() {
          return [{ id: "role" }];
        }
      },
      ItemsService: class {
        constructor(readonly collection: string) {}
        async createOne(row: (typeof rows)[number]) {
          if (this.collection === "municipalities") rows.push(row);
          return this.collection;
        }
      },
      MailService: class {
        async send() {
          return true;
        }
      },
    },
  };
  type Setup = Parameters<typeof registration.handler>;
  registration.handler(router as unknown as Setup[0], context as unknown as Setup[1]);
  const statuses = await Promise.all(
    keys.map((ars, i) =>
      register(
        {
          accountability: { user: "admin", admin: true },
          body: {
            mode: "create",
            ars,
            ...(provided ? { keys } : {}),
            municipalityName: "Nettetal",
            firstName: "Test",
            lastName: "Team",
            email: `test${i}@example.test`,
          },
        },
        { setHeader() {}, status: (code: number) => ({ json: () => code }) },
      ),
    ),
  );
  assert.deepEqual(teamLocks, [keys[0], keys[0]]);
  assert.deepEqual(statuses.sort(), [201, 409]);
  assert.equal(users, 1);
  assert.equal(rows.length, 1);
}

test("SLZ aliases override the edition snapshot for search, detail, reverse links and registration", async () => {
  const stored = "051660016000",
    precise = "051660016099";
  const area = {
    ars: stored,
    municipality_ars: precise,
    name: "Nettetal",
    prefix: "Stadt",
    level: 5,
    population: 41000,
    is_reasonable_for_municipal_rating: true,
  };
  const calls: string[] = [];
  const directory = load("server/utils/municipalityDirectory.ts", {
    "./stadtlandzahl": {
      fetchStadtlandzahl: async (path: string, { params }: Row) => {
        assert.equal(path, "/api/search/areas/");
        calls.push(params.q);
        return { results: [area] };
      },
    },
  });
  const deps = { "~/server/utils/municipalityDirectory": directory };
  const search = load("server/api/area-search.get.ts", deps, {
    fetchStadtlandzahl: async () => ({ results: [area] }),
  }).default;
  const [hit] = await search({ query: { term: "Nettetal" } });
  assert.equal(hit.ars, stored);
  assert.equal(hit.municipalityArs, precise);
  assert.equal(hit.municipality_ars, undefined);
  const lookup = load("server/api/area-by-slug.get.ts", deps, {
    fetchStadtlandzahl: async (path: string) => {
      assert.equal(path, "/api/areas/nettetal--" + stored + "/");
      return area;
    },
  }).default;
  assert.equal(
    (await lookup({ query: { slug: "nettetal--" + precise, municipalityArs: "true" } })).municipalityArs,
    precise,
  );
  const register = load("server/utils/registrationMunicipality.ts", {
    "./municipalityDirectory": directory,
    "@directus/sdk": { readItems: (_collection: string, query: Row) => query },
    "./directusServerClient": {
      createDirectusServerClient: () => ({
        request: async (query: Row) => {
          assert.deepEqual(plain(query.filter._or[0].ars._in), [stored, precise]);
          return [];
        },
      }),
    },
    "./stadtlandzahl": {},
  });
  for (const key of [stored, precise]) {
    const registered = await register.registrationMunicipalities(key);
    assert.deepEqual(plain(registered.keys), [stored, precise]);
    assert.equal(registered.registrationArs, precise);
  }
  assert.deepEqual(calls, [precise]);
  assert.deepEqual(plain(directory.municipalityKeys("051660016016")), ["051660016016"]);
  await directory.resolveMunicipality(stored, { ars: stored, municipality_ars: null });
  assert.deepEqual(plain(directory.municipalityKeys(stored)), [stored]);
  assert.deepEqual(plain(directory.municipalityKeys(precise)), [precise]);
  assert.equal(directory.municipalityArs(stored), null);
});

test("stored keys win over aliases, ambiguous claims are refused and simultaneous lookups coalesce", async () => {
  const ars = "051660016000",
    municipality_ars = "051660016016";
  let calls = 0;
  const directory = load("server/utils/municipalityDirectory.ts", {
    "./stadtlandzahl": {
      fetchStadtlandzahl: async (_path: string, { params }: Row) => {
        calls++;
        return {
          results: params.q === ars ? [{ ars, municipality_ars }] : [{ ars: municipality_ars, municipality_ars: null }],
        };
      },
    },
  });
  await Promise.all([directory.resolveMunicipality(ars), directory.resolveMunicipality(ars)]);
  assert.equal(calls, 2);
  assert.deepEqual(plain(directory.municipalityKeys(ars)), [ars]);
  assert.deepEqual(plain(directory.municipalityKeys(municipality_ars)), [municipality_ars]);
  const duplicate = load("server/utils/municipalityDirectory.ts", {
    "./stadtlandzahl": {
      fetchStadtlandzahl: async () => ({
        results: [
          { ars, municipality_ars },
          { ars: "051660017000", municipality_ars },
        ],
      }),
    },
  });
  assert.deepEqual(plain(await duplicate.resolveMunicipality(municipality_ars)), {
    area: municipality_ars,
    municipality: null,
  });
});

test("late SLZ numeric responses cannot rejoin a withdrawn pair from either direction", async () => {
  const area = "051660016000";
  const town = "051660016016";
  for (const [requested, updated] of [
    [town, area],
    [area, town],
  ]) {
    let release!: () => void;
    const delayed = new Promise<void>((resolve) => {
      release = resolve;
    });
    const directory = load("server/utils/municipalityDirectory.ts", {
      "./stadtlandzahl": {
        fetchStadtlandzahl: async () => {
          await delayed;
          return { results: [{ ars: area, municipality_ars: town }] };
        },
      },
    });
    const previous = directory.resolveMunicipality(requested);
    await directory.resolveMunicipality(updated, { ars: updated, municipality_ars: null });
    release();
    assert.deepEqual(plain(await previous), { area: requested, municipality: null });
    for (const key of [area, town]) {
      assert.deepEqual(plain(directory.municipalityKeys(key)), [key]);
      assert.equal(directory.directoryArs(key), key);
    }
  }
});

test("a changed SLZ alias starts its own verification while identical claims share the request", async () => {
  const ars = "051660016000";
  const former = "051660016016";
  const current = "051660016099";
  let release!: () => void;
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  const calls: string[] = [];
  const directory = load("server/utils/municipalityDirectory.ts", {
    "./stadtlandzahl": {
      fetchStadtlandzahl: async (_path: string, { params }: Row) => {
        calls.push(params.q);
        if (params.q === former) await delayed;
        return { results: [{ ars, municipality_ars: params.q }] };
      },
    },
  });
  const verify = (municipality_ars: string) => directory.resolveMunicipality(ars, { ars, municipality_ars });
  const previous = verify(former);
  const changed = [verify(current), verify(current)];
  assert.deepEqual(calls, [former, current]);
  for (const result of await Promise.all(changed)) assert.equal(result.municipality, current);
  release();
  assert.equal((await previous).municipality, current);
  assert.deepEqual(plain(directory.municipalityKeys(former)), [former]);
  assert.deepEqual(plain(directory.municipalityKeys(ars)), [ars, current]);
});

test("legacy SLZ responses cannot undo an explicit withdrawal through the other key", async () => {
  const ars = "051660016000";
  const former = "051660016016";
  const directory = load("server/utils/municipalityDirectory.ts", {
    "./stadtlandzahl": { fetchStadtlandzahl: async () => ({ results: [{ ars }] }) },
  });
  await directory.resolveMunicipality(ars, { ars, municipality_ars: null });
  assert.deepEqual(plain(await directory.resolveMunicipality(former)), { area: former, municipality: null });
  assert.deepEqual(plain(directory.municipalityKeys(ars)), [ars]);
});

test("failed reverse checks retire the previous team key and fresh claims can recover", async () => {
  const ars = "051660016000";
  const former = "051660016016";
  const next = "051660016099";
  let offline = false;
  const directory = load("server/utils/municipalityDirectory.ts", {
    "./stadtlandzahl": {
      fetchStadtlandzahl: async (_path: string, { params }: Row) => {
        if (offline) throw new Error("offline");
        return { results: [{ ars, municipality_ars: params.q }] };
      },
    },
  });
  const register = load("server/utils/registrationMunicipality.ts", {
    "./municipalityDirectory": directory,
    "@directus/sdk": { readItems: (_collection: string, query: Row) => query },
    "./directusServerClient": {
      createDirectusServerClient: () => ({ request: async () => [] }),
    },
    "./stadtlandzahl": {},
  });
  await directory.resolveMunicipality(ars, { ars, municipality_ars: former });
  offline = true;
  await directory.resolveMunicipality(ars, { ars, municipality_ars: next });
  assert.deepEqual(plain((await register.registrationMunicipalities(ars)).keys), [ars]);
  assert.deepEqual(plain(directory.municipalityKeys(former)), [former]);
  offline = false;
  await directory.resolveMunicipality(ars, { ars, municipality_ars: next });
  assert.deepEqual(plain((await register.registrationMunicipalities(ars)).keys), [ars, next]);
});

test("replaced SLZ requests count toward the concurrency limit until settled", async () => {
  const ars = "051660016000";
  let release!: () => void;
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  const directory = load("server/utils/municipalityDirectory.ts", {
    "./stadtlandzahl": {
      fetchStadtlandzahl: async (_path: string, { params }: Row) => {
        calls++;
        await delayed;
        return { results: [{ ars, municipality_ars: params.q }] };
      },
    },
  });
  const verify = (n: number) =>
    directory.resolveMunicipality(ars, { ars, municipality_ars: String(51660016100 + n).padStart(12, "0") });
  const requests = Array.from({ length: 33 }, (_, i) => verify(i));
  assert.equal(calls, 32);
  release();
  await Promise.all(requests);
  assert.deepEqual(plain(directory.municipalityKeys(ars)), [ars]);
  assert.equal((await verify(32)).municipality, "051660016132");
  assert.equal(calls, 33);
});
