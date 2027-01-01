import { coalescePublicRead } from "../../../src/frontend/server/utils/coalescePublicRead.ts";
import {
  publicJobOrganisation,
  readWithOrganisationDarkLogo,
} from "../../../src/frontend/server/utils/organisationLogos.js";
import { loggingModule } from "./lib/loggingModules.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as municipalityContracts from "../../../src/frontend/shared/contracts/municipality.js";
import * as searchContracts from "../../../src/frontend/shared/contracts/search.js";
import { CONTENT_LOCALE_QUERY } from "../../../src/frontend/shared/contentTranslation.js";
import { MapResponseSchema } from "../../../src/frontend/shared/contracts/map.js";
import { municipalitySize, municipalityType } from "../../../src/frontend/shared/municipalityClassification.js";
import * as contentContracts from "../../../src/frontend/shared/contracts/content.js";
import * as organisationTeams from "../../../src/frontend/shared/organisationTeams.js";
import { parseAuthentikMailGroups } from "../../../src/frontend/server/utils/authentikMail.js";

const frontend = createRequire(new URL("../../../src/frontend/package.json", import.meta.url));
type Row = Record<string, any>;
type Command = { collection: string; query: Row };
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const h3 = {
  defineEventHandler: (handler: unknown) => handler,
  createError: (options: object) => Object.assign(new Error("Controlled public API error"), options),
  getQuery: (event: Row) => event.query ?? {},
  getRouterParam: (event: Row, key: string) => event.params?.[key],
  setResponseHeader() {},
};

// Run production modules with only their transport/Nuxt boundaries replaced.
function load(path: string, dependencies: Record<string, unknown>, globals: Row = {}): Row {
  const module = { exports: {} };
  const compiled = ts.transpileModule(readFileSync(new URL(`../../../src/frontend/${path}`, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  runInNewContext(
    compiled.outputText,
    {
      module,
      exports: module.exports,
      ...globals,
      require: (id: string) => {
        if (!(id in dependencies)) {
          if (id.endsWith("/publicReadCommand"))
            return load(
              "server/utils/publicReadCommand.ts",
              { "@directus/sdk": dependencies["@directus/sdk"] },
              { Buffer },
            );
          if (id.endsWith("/coalescePublicRead")) return { coalescePublicRead };
          const logging = loggingModule(id);
          if (logging) return logging;
          if (id === "~/server/utils/cmsValue") return load("server/utils/cmsValue.ts", {});
          if (id === "~/shared/contracts/navigation") return frontend("./shared/contracts/navigation.ts");
          if (id === "zod") return frontend("zod");
          if (id === "~/shared/municipalityArs") return frontend("./shared/municipalityArs.ts");
          if (id === "~/shared/municipalityClassification") return { municipalitySize, municipalityType };
          if (id === "~/shared/municipality-score-publishing")
            return frontend("./shared/municipality-score-publishing.ts");
          if (id === "~/shared/contracts/municipality") return municipalityContracts;
          if (id === "~/shared/contracts/sectors") return frontend("./shared/contracts/sectors.ts");
          if (id.endsWith("/measureSectors"))
            return load("server/utils/measureSectors.ts", {
              "@directus/sdk": dependencies["@directus/sdk"],
              "./cmsValue": load("server/utils/cmsValue.ts", {}),
            });
          if (id === "~/shared/contracts/search") return searchContracts;
          if (id === "~/shared/contentTranslation") return { CONTENT_LOCALE_QUERY };
          if (id === "~/server/utils/parseCms" || id === "./parseCms")
            return load("server/utils/parseCms.ts", { h3, zod: frontend("zod") });
          if (id === "~/server/utils/organisationLogos") return { publicJobOrganisation, readWithOrganisationDarkLogo };
          if (id === "./publicQuery") return load("server/utils/publicQuery.ts", { h3 });
        }
        assert.ok(id in dependencies, `Unexpected dependency in ${path}: ${id}`);
        return dependencies[id];
      },
    },
    { filename: path },
  );
  return module.exports;
}

function cms(respond: (command: Command) => Row | Row[] | Promise<Row | Row[]>) {
  const commands: Command[] = [];
  const client = {
    request: async (command: Command) => {
      commands.push(plain(command));
      return respond(command);
    },
  };
  return {
    commands,
    client,
    dependencies: {
      h3,
      "@directus/sdk": {
        readItems: (collection: string, query: Row) => ({ collection, query }),
        readSingleton: (collection: string, query: Row) => ({ collection, query, singleton: true }),
      },
      "./directusServerClient": { createDirectusServerClient: () => client },
      "../../utils/directusServerClient": { createDirectusServerClient: () => client },
      "../../../utils/directusServerClient": { createDirectusServerClient: () => client },
    },
  };
}

test("organisation teams expose opted-in leaders and checked contacts without private user fields", async () => {
  const leader = {
    id: "visible-user",
    first_name: "Visible",
    last_name: "Leader",
    avatar: null,
    show_on_team_page: true,
    email: "private@example.org",
    token: "private-token",
  };
  const transport = cms(() => [
    {
      team_key: "tour_ost_2026",
      label: "Tour",
      category: "project",
      status: "completed",
      accepts_jobs: false,
      email: null,
      color: "#9d9d9c",
      tasks: [],
      head: null,
      deputy: null,
      contacts: [],
      members: [],
      // A Team that does not accept jobs never lists one, even when an editor linked it earlier.
      jobs: [{ job_offers_id: { slug: "stale", role_title: "Stale", type: "volunteer", status: "published" } }],
    },
    {
      team_key: "software_development",
      label: "Technology",
      category: "topic",
      status: "active",
      description: "Builds the website.",
      email: "team@example.org",
      color: "#AFCA0B",
      tasks: [],
      head: leader,
      deputy: { ...leader, id: "hidden-user", show_on_team_page: false },
      contacts: [{ type: "phone", value: "+49 (30) 123-456", label: "Office", private_note: "hidden" }],
      members: [
        { directus_users_id: { id: "visible-member", show_on_team_page: true } },
        { directus_users_id: { id: "visible-member", show_on_team_page: true } },
        { directus_users_id: { id: "hidden-member", show_on_team_page: false } },
        { directus_users_id: null },
      ],
      jobs: [
        { job_offers_id: { slug: "developer", role_title: "Developer", type: "volunteer", status: "published" } },
        { job_offers_id: { slug: "developer", role_title: "Developer", type: "volunteer", status: "published" } },
        { job_offers_id: { slug: "draft", role_title: "Draft", type: "volunteer", status: "draft" } },
        { job_offers_id: { slug: "broken", role_title: "Broken", type: "unknown", status: "published" } },
        { job_offers_id: null },
      ],
      private_notes: "hidden",
    },
  ]);
  const group = "e1922d68-a574-433a-a190-cd01328f7575";
  const route = load(
    "server/api/public/organisation-teams.get.ts",
    {
      ...transport.dependencies,
      "~/shared/contracts/content": contentContracts,
      "~/shared/organisationTeams": organisationTeams,
      "../../utils/publicItems": load("server/utils/publicItems.ts", transport.dependencies),
      "../../utils/authentikMail": { parseAuthentikMailGroups },
      "../../utils/mailRouting": {
        readMailGroup: (_config: unknown, id: string) => {
          assert.equal(id, group);
          return { name: "Technology group", address: "tech@example.org", recipients: ["private@example.org"] };
        },
      },
    },
    // Environments may still map the former key until their configuration is updated.
    { useRuntimeConfig: () => ({ authentikMailGroups: JSON.stringify({ technik: group }) }) },
  ).default;
  const teams = plain(await route({}));
  // Topic Teams precede project Teams, whatever the CMS sort order.
  assert.deepEqual(
    teams.map((entry: Row) => entry.team_key),
    ["software_development", "tour_ost_2026"],
  );
  const [team] = teams;
  assert.equal(teams[1].status, "completed");
  assert.equal(teams[1].accepts_jobs, false);
  assert.deepEqual(teams[1].jobs, []);
  // Records written before the flag existed keep their jobs section.
  assert.equal(teams[0].accepts_jobs, true);
  assert.equal(team.category, "topic");
  assert.equal(team.description, "Builds the website.");
  assert.deepEqual(team.member_ids, ["visible-member"]);
  assert.deepEqual(team.jobs, [{ slug: "developer", role_title: "Developer", type: "volunteer" }]);
  assert.deepEqual(team.head, { id: "visible-user", first_name: "Visible", last_name: "Leader", avatar: null });
  assert.equal(team.deputy, null);
  assert.equal(team.label, "Technology group");
  assert.equal(team.email, "tech@example.org");
  assert.deepEqual(team.contacts, [{ type: "phone", value: "+49 (30) 123-456", label: "Office" }]);
  assert.equal(JSON.stringify(team).includes("private"), false);
  const fields = transport.commands[0]!.query.fields as string[];
  assert.ok(fields.includes("head.show_on_team_page"));
  assert.ok(fields.includes("deputy.avatar"));
  assert.ok(fields.includes("members.directus_users_id.show_on_team_page"));
  assert.ok(fields.includes("jobs.job_offers_id.status"));
  assert.ok(fields.includes("accepts_jobs"));
  assert.ok(!fields.some((field) => field === "*" || field.endsWith(".email") || field.endsWith(".token")));
});

test("Lokalteam locations expose one rounded point per team and nothing else", async () => {
  const reads: Row[] = [];
  const transport = cms(() => []);
  let allowed = true;
  const route = load(
    "server/api/public/localteam-locations.get.ts",
    {
      "~/server/utils/rateLimit": {
        rateLimit: (_event: unknown, key: string) => {
          assert.equal(key, "localteam-locations");
          return allowed;
        },
      },
      ...transport.dependencies,
      "~/shared/contracts/content": contentContracts,
      "../../utils/publicItems": {
        readPublicItems: async (collection: string, query: Row, maximum: number) => {
          assert.equal(maximum, 15000);
          reads.push({ collection, query: plain(query) });
          return [
            { localteam_id: "team-a", geolocation: { type: "Point", coordinates: [13.404954, 52.520008] } },
            // A second municipality of the same Lokalteam does not add a second dot.
            { localteam_id: "team-a", geolocation: { type: "Point", coordinates: [11.5, 48.1] } },
            { localteam_id: 7, geolocation: { type: "Point", coordinates: [9.993682, 53.551086] }, name: "private" },
            { localteam_id: "team-c", geolocation: null },
          ];
        },
      },
    },
    {
      defineCachedFunction: (read: unknown, options: Row) => {
        assert.equal(options.swr, false);
        assert.equal(options.maxAge, 60);
        return read;
      },
    },
  ).default;
  const headers: Record<string, string> = {};
  const locations = plain(
    await route({ node: { res: { setHeader: (key: string, value: string) => (headers[key] = value) } } }),
  );
  assert.deepEqual(locations, [
    [13.4, 52.52],
    [9.99, 53.55],
  ]);
  allowed = false;
  await assert.rejects(route({}), { statusCode: 429 });
  assert.equal(reads.length, 1);
  assert.equal(reads[0]!.collection, "municipalities");
  const query = reads[0]!.query as Row;
  assert.deepEqual(query.fields, ["localteam_id", "geolocation"]);
  assert.deepEqual(query.filter, {
    status: { _eq: "published" },
    localteam_id: { status: { _in: ["published", "draft"] } },
    geolocation: { _nnull: true },
  });
});

test("organisation members expose only the public contract and opt-in email", async () => {
  const commands: Row[] = [];
  const route = load(
    "server/api/org-members.get.ts",
    {
      "@directus/sdk": { readUsers: (query: Row) => ({ collection: "directus_users", query }) },
      "~/shared/contracts/content": contentContracts,
      "../utils/directusServerClient": {
        createDirectusServerClient: () => ({
          request: async (command: Row) => {
            commands.push(plain(command));
            return [
              {
                id: "member",
                first_name: "Ada",
                last_name: "Example",
                avatar: null,
                bio: "<ul><li>Maps</li></ul>",
                email: "login@example.org",
                password: "hidden",
                public_email: "ada@example.org",
                teams: [
                  { organisation_teams_id: { team_key: "board" } },
                  { organisation_teams_id: { team_key: "board" } },
                  { organisation_teams_id: null },
                ],
              },
              { id: "invalid-email", avatar: null, public_email: "not an address" },
            ];
          },
        }),
      },
    },
    { defineEventHandler: (handler: unknown) => handler },
  ).default;
  const [member, invalid] = plain(await route({}));
  assert.deepEqual(member, {
    id: "member",
    first_name: "Ada",
    last_name: "Example",
    avatar: null,
    bio: "<ul><li>Maps</li></ul>",
    public_email: "ada@example.org",
  });
  assert.equal(invalid.public_email, null);
  const query = commands[0]!.query;
  assert.deepEqual(query.filter, { show_on_team_page: { _eq: true } });
  assert.ok(!query.fields.includes("email"));
  assert.ok(!query.fields.some((field: string) => field.startsWith("teams.")));
  assert.ok(!query.fields.some((field: string) => field === "*" || field.includes("password")));
});

test("organisation contacts preserve legacy email and reject injected links, headers and invalid phone numbers", () => {
  const { organisationContacts, organisationContactHref } = load("utils/organisationContacts.ts", {
    "~/shared/contracts/content": contentContracts,
  });
  const email = { type: "email", value: "team@example.org", label: null };
  const phone = { type: "phone", value: "+49 (30) 123-456", label: "Office" };
  assert.deepEqual(plain(organisationContacts("team@example.org", [email, phone])), [email, phone]);
  assert.equal(organisationContactHref(phone), "tel:+4930123456");
  assert.equal(organisationContactHref(email), "mailto:team@example.org");
  assert.deepEqual(plain(organisationContacts("bad@example.org?bcc=private@example.org", [])), []);
  for (const contact of [
    { type: "email", value: "bad@example.org\r\nBcc: private@example.org" },
    { type: "phone", value: "javascript:alert(1)" },
    { type: "phone", value: "tel:+4930123" },
    { type: "phone", value: "---" },
    { type: "url", value: "https://example.org" },
  ])
    assert.equal(contentContracts.OrganisationContactSchema.safeParse(contact).success, false);
  const legacy = contentContracts.OrganisationTeamSchema.parse({ team_key: "technik" });
  assert.equal(legacy.category, "topic");
  assert.equal(legacy.status, "active");
  assert.deepEqual(legacy.member_ids, []);
  assert.deepEqual(legacy.jobs, []);
  assert.equal(legacy.head, null);
  assert.equal(legacy.deputy, null);
  assert.deepEqual(legacy.contacts, []);
});

test("public pagination returns all rows with stable order, preserving publication filters", async () => {
  const rows = Array.from({ length: 2001 }, (_, id) => ({ id }));
  const transport = cms(({ query }) => rows.slice(query.offset, query.offset + query.limit));
  const { readPublicItems } = load("server/utils/publicItems.ts", transport.dependencies);
  assert.deepEqual(plain(await readPublicItems("climate_tools", { filter: { status: { _eq: "published" } } })), rows);
  assert.deepEqual(
    transport.commands.map(({ query }) => query.offset),
    [0, 1000, 2000],
  );
  for (const { query } of transport.commands) {
    assert.deepEqual(query.sort, ["id"]);
    assert.equal(query.filter.status._eq, "published");
  }
});

test("public pagination fails explicitly at its bound instead of truncating data", async () => {
  const transport = cms(({ query }) => Array.from({ length: query.limit }, (_, id) => ({ id })));
  const { readPublicItems } = load("server/utils/publicItems.ts", transport.dependencies);
  await assert.rejects(() => readPublicItems("municipalities", {}, 1000), { statusCode: 502 });
  assert.equal(transport.commands.length, 2);
});

test("public blocks reject invalid scopes and never read blocks for a private parent", async () => {
  const transport = cms(() => []);
  const { readPublicBlocks } = load("server/utils/publicBlocks.ts", transport.dependencies);
  for (const scope of [
    ["directus_users", "id"],
    ["pages", ""],
    ["pages", "../private"],
  ]) {
    await assert.rejects(() => readPublicBlocks(...scope), { statusCode: 400 });
  }
  assert.equal(transport.commands.length, 0);
  await assert.rejects(() => readPublicBlocks("pages", "draft-page"), { statusCode: 404 });
  assert.deepEqual(
    transport.commands.map((c) => c.collection),
    ["pages"],
  );
  assert.equal(transport.commands[0]?.query.filter.status._eq, "published");
});

test("tour report blocks require a published stop, report and tour, then select only scoped published blocks", async () => {
  const transport = cms(({ collection }) => (collection === "blocks" ? [{ uuid: "public" }] : [{ id: "stop" }]));
  const { readPublicBlocks } = load("server/utils/publicBlocks.ts", transport.dependencies);
  assert.deepEqual(plain(await readPublicBlocks("success_project_tour_stops", "stop", "report")), [{ uuid: "public" }]);
  const parent = transport.commands[0]!.query.filter;
  assert.equal(parent.status._eq, "published");
  assert.equal(parent.report_status._eq, "published");
  assert.equal(parent.tour.status._eq, "published");
  assert.deepEqual(transport.commands[1]!.query.filter, {
    entity_type: { _eq: "success_project_tour_stops" },
    entity_uuid: { _eq: "stop" },
    field_name: { _eq: "report" },
    status: { _eq: "published" },
  });
});

const catalogs = [
  { id: "current-id", name: "v1.0", isCurrentFrontend: true },
  { id: "old-id", name: "beta" },
];
test("statistics accept dotted catalog names and retain map coordinates through the actual score relation", async () => {
  const transport = cms(() => []);
  const reads: Command[] = [];
  const municipality = {
    id: "city",
    slug: "city",
    status: "published",
    localteam_id: "team",
    name: "Public city",
    image: "public-image",
    image_credits: "photo credit",
    geolocation: { type: "Point", coordinates: [13, 52] },
    privateNote: "secret",
  };
  const route = load("server/api/public/stats/[catalog].get.ts", {
    ...transport.dependencies,
    "../../../utils/rateLimit": { rateLimit: async () => true },
    "../../../utils/municipalityParticipation": frontend("./server/utils/municipalityParticipation.ts"),
    "../../../utils/municipalityPageData": {
      latestAssessment: async () => "2026-05-01T10:00:00Z",
      readPublicCatalogs: async () => catalogs,
      publicMeasureFields: ["id", "name"],
    },
    "../../../utils/publicItems": {
      readPublicItems: async (collection: string, query: Row) => {
        reads.push({ collection, query: plain(query) });
        if (collection === "municipality_scores" && query.fields.length === 2)
          return [{ municipality: "city", percentage_rated: 100 }];
        if (collection === "municipality_scores")
          return [
            {
              id: "score",
              municipality,
              published: true,
              percentage_rated: 100,
              score_total: null,
              score_max: null,
              score_points: null,
              rank: null,
              score_agriculture: null,
              score_buildings: null,
              score_energy: null,
              score_industry: null,
              score_management: null,
              score_transport: null,
            },
          ];
        return collection === "municipalities" ? [municipality] : [];
      },
    },
  });
  const result = await route.default({ params: { catalog: "v1.0" } });
  function checkList(response: Row) {
    assert.equal(response.municipalities.length, 1);
    assert.equal(response.municipalities[0].image ?? null, null);
    assert.equal(response.municipalities[0].image_credits ?? null, null);
    assert.equal(response.scores[0].municipality.image, "public-image");
    assert.equal(response.scores[0].municipality.image_credits, "photo credit");
    for (const { query } of reads.filter(({ collection }) => collection === "municipalities")) {
      assert.ok(!query.fields.includes("image") && !query.fields.includes("image_credits"));
    }
  }
  checkList(result);
  assert.deepEqual(plain(result.scores[0].municipality.geolocation), municipality.geolocation);
  assert.ok(!JSON.stringify(result).includes("secret"));
  const scoreQuery = reads.find((read) => read.collection === "municipality_scores")!.query;
  assert.ok(scoreQuery.fields.includes("municipality.geolocation"));
  assert.equal(scoreQuery.filter.catalog_version._eq, "current-id");
  assert.equal(scoreQuery.filter.published._eq, true);
  assert.equal(scoreQuery.filter.percentage_rated._gte, 100);
  assert.equal(scoreQuery.filter.municipality.status._eq, "published");
  assert.ok(!JSON.stringify(scoreQuery).includes("localteam_id."));
  assert.deepEqual(reads.find((read) => read.collection === "ratings_measures")!.query.filter.localteam_id._in, [
    "team",
  ]);
  reads.length = 0;
  const ranking = await route.default({ params: { catalog: "v1.0" }, query: { view: "ranking" } });
  assert.deepEqual(
    reads.map((read) => read.collection),
    ["municipality_scores"],
  );
  assert.deepEqual(plain(ranking.scores), plain(result.scores));
  assert.equal(ranking.assessedAt, "2026-05-01T10:00:00Z");
  assert.deepEqual(plain(ranking.ratings), []);
  assert.equal(reads[0]!.query.filter.percentage_rated._gte, 100);
  reads.length = 0;
  checkList(await route.default({ params: { catalog: "v1.0" }, query: { view: "statistics" } }));
  const scores = reads.filter((r) => r.collection === "municipality_scores");
  assert.equal(scores[0]!.query.filter.percentage_rated._gte, 100);
  assert.deepEqual(scores[1]!.query.fields, ["municipality", "percentage_rated"]);
  assert.equal(scores[1]!.query.filter.percentage_rated, undefined);
  await assert.rejects(() => route.default({ params: { catalog: "../private" } }), { statusCode: 400 });
  await assert.rejects(() => route.default({ params: { catalog: "missing" } }), { statusCode: 404 });
});

test("measure comparisons retain the published status and normalize ratings for chart consumers", async () => {
  const municipality = {
    id: "city",
    name: "Public city",
    slug: "city",
    status: "published",
    localteam_id: "team",
    privateNote: "secret",
  };
  const transport = cms(({ collection, query }) => {
    if (collection === "measures") return [{ id: "measure", catalog_version: "current-id" }];
    if (collection === "municipality_scores") {
      assert.ok(query.fields.includes("municipality.status"));
      assert.equal(query.filter.published._eq, true);
      assert.equal(query.filter.percentage_rated._gte, 100);
      assert.equal(query.filter.municipality.status._eq, "published");
      assert.equal(query.filter.catalog_version._eq, "current-id");
      return [{ municipality, catalog_version: "current-id", published: true, percentage_rated: "100" }];
    }
    assert.equal(collection, "ratings_measures");
    assert.equal(query.filter.status._eq, "published");
    assert.equal(query.filter.approved._eq, true);
    assert.deepEqual(plain(query.filter.localteam_id._in), ["team"]);
    return [{ localteam_id: "team", rating: "0.75", applicable: true }];
  });
  const route = load("server/api/public/measure-ratings.get.ts", transport.dependencies).default;
  const result = await route({ query: { measureId: "11111111-1111-4111-8111-111111111111" } });
  assert.equal(result.ratings[0].rating, 0.75);
  assert.equal(result.ratings[0].localteam_id.municipality_id[0].status, "published");
  assert.ok(!JSON.stringify(result).includes("secret"));
});

test("measure history adds only missing complete public coverage from the same catalogue", async () => {
  const measureId = "11111111-1111-4111-8111-111111111111";
  const score = (team: string, status = "published") => ({
    catalog_version: "current",
    published: true,
    percentage_rated: "100",
    municipality: { id: team, name: team, slug: team, status, localteam_id: team, privateNote: "PRIVATE" },
  });
  const transport = cms(({ collection, query }) => {
    if (collection === "measures") {
      assert.equal(query.filter.status._eq, "published");
      assert.equal(query.filter.catalog_version.hidden._eq, false);
      return [{ id: measureId, catalog_version: "current" }];
    }
    if (collection === "municipality_scores")
      return [
        score("rated"),
        score("without-row"),
        score("without-row"),
        score("PRIVATE-draft", "draft"),
        { ...score("PRIVATE-incomplete"), percentage_rated: "99.99" },
        { ...score("PRIVATE-preview"), published: false, preview_enabled: true },
        { ...score("PRIVATE-other-catalogue"), catalog_version: "older" },
        { ...score("PRIVATE-no-team"), municipality: null },
      ];
    assert.equal(collection, "ratings_measures");
    assert.equal(query.filter.measure_id._eq, measureId);
    assert.deepEqual(plain(query.filter.localteam_id._in), ["rated", "without-row"]);
    assert.equal(query.filter.approved._eq, true);
    assert.equal(query.filter.measure_published._eq, true);
    assert.equal(query.filter.status._eq, "published");
    return [{ localteam_id: "rated", rating: "0", applicable: true, source: "PRIVATE" }];
  });
  const route = load("server/api/public/measure-ratings.get.ts", transport.dependencies).default;
  const history = await route({ query: { measureId, view: "history" } });
  assert.equal(transport.commands.length, 3, "Coverage must not query an additional collection");
  assert.equal(history.ratings.length, 1);
  assert.equal(history.ratings[0].rating, 0);
  assert.deepEqual(plain(history.unratedMunicipalities), [
    { localteam_id: "without-row", name: "without-row", slug: "without-row" },
  ]);
  assert.ok(!JSON.stringify(history).includes("PRIVATE"));
  const ordinary = await route({ query: { measureId } });
  assert.deepEqual(plain(ordinary), { ratings: plain(history.ratings) });
});

test("public map includes progress metadata but redacts unpublished and incomplete assessment results", async () => {
  const reads: Command[] = [];
  const transport = cms(() => []);
  const rows = [
    { published: false, percentage_rated: "40", score_total: "PRIVATE-SCORE" },
    { published: true, percentage_rated: "99", score_total: "PRIVATE-SCORE" },
    { published: true, percentage_rated: "100", score_total: "75" },
  ].map((score, i) => ({
    ...score,
    preview_token: "PRIVATE-TOKEN",
    municipality: {
      name: `City ${i}`,
      slug: `city-${i}`,
      ars: ["053820012000", "invalid", null][i],
      geolocation: null,
      population: 1080000,
      municipality_type: null,
      public_contact: "PRIVATE-CONTACT",
    },
  }));
  const route = load("server/api/public/map.get.ts", {
    ...transport.dependencies,
    "~/shared/contracts/map": { MapResponseSchema },
    "~/server/utils/municipalityPageData": {
      readPublicCatalogs: async () => catalogs,
      catalogForRequest: () => catalogs[0],
    },
    "~/server/utils/publicItems": {
      readPublicItems: async (collection: string, query: Row) => {
        reads.push({ collection, query: plain(query) });
        return rows;
      },
    },
  }).default;
  const result = await route({ query: { v: "v1.0" } });
  assert.equal(result.scores.length, 3);
  assert.deepEqual(plain(result.scores.map((score: Row) => score.score_total)), [null, null, 75]);
  assert.equal(result.scores[0].municipality.municipality_type, "big_city");
  assert.ok(reads[0]!.query.fields.includes("municipality.ars"));
  assert.deepEqual(plain(result.scores.map((score: Row) => score.municipality.ars)), ["053820012000", null, null]);
  assert.ok(!JSON.stringify(result).includes("PRIVATE"));
  const filter = reads[0]!.query.filter;
  assert.equal(filter.catalog_version._eq, "current-id");
  assert.deepEqual(plain(filter.municipality.status._in), ["published", "draft"]);
  assert.equal(filter.municipality.localteam_id._nnull, true);
  assert.equal(filter.percentage_rated._gt, 0);
});

test("measure projections select real columns rather than the feasibility interface alias", () => {
  const transport = cms(() => []);
  const { publicMeasureFields } = load("server/utils/municipalityPageData.ts", {
    ...transport.dependencies,
    "./municipalityPreview": { verifyMunicipalityPreview: async () => false },
  });
  // Directus stores this as an interface-only alias, without a data column.
  assert.match(
    readFileSync(new URL("../../../src/directus/schema/fields/measures/feasibility.yaml", import.meta.url), "utf8"),
    /^type: alias$/m,
  );
  assert.ok(!publicMeasureFields.includes("feasibility"));
  assert.ok(publicMeasureFields.includes("feasibility_economical"));
  assert.ok(publicMeasureFields.includes("description_about"));
});

test("locked municipality reads stop at structured facts even with an incomplete published score", async () => {
  const identity = {
    id: "city",
    slug: "city",
    name: "City",
    ars: "110000000001",
    status: "published",
    localteam_id: { id: "team", date_created: null },
    state: "Berlin",
    population: 50000,
    municipality_type: "small_city",
    climate_region_type: null,
    geolocation: { type: "Point", coordinates: [13, 52] },
  };
  const transport = cms(({ collection, query }) => {
    if (collection === "measure_catalog") return catalogs;
    if (collection === "municipalities") {
      assert.ok(!query.fields.includes("description"));
      return [
        { ...identity, description: "private draft", public_contact: "private", overall_status_comment: "private" },
      ];
    }
    assert.equal(collection, "municipality_scores");
    assert.equal(query.filter.published._eq, true);
    assert.equal(query.filter.percentage_rated._gte, 100);
    return [
      {
        id: "partial",
        catalog_version: "current-id",
        published: true,
        percentage_rated: 99,
        score_total: 82,
        score_max: 100,
        score_points: 82,
        rank: 1,
        score_agriculture: 50,
        score_buildings: 50,
        score_energy: 50,
        score_industry: 50,
        score_management: 50,
        score_transport: 50,
      },
    ];
  });
  const { loadMunicipalityPageData } = load("server/utils/municipalityPageData.ts", {
    ...transport.dependencies,
    "./municipalityPreview": { verifyMunicipalityPreview: async () => false },
  });
  const result = await loadMunicipalityPageData(transport.client, "city");
  assert.deepEqual(plain(result.municipality), identity);
  assert.deepEqual(plain(result.directusData), {});
  assert.equal(transport.commands.length, 3);
});

test("current profiles prefer complete publications, then the newest older catalogue without changing previews", async () => {
  const versions = [
    { id: "first", name: "alpha", date_created: "2023-02-01" },
    { id: "future", name: "next", date_created: "2026-02-01" },
    { id: "current", name: "v1.0", date_created: "2025-02-01", isCurrentFrontend: true, isCurrentBackend: true },
    { id: "old", name: "beta", date_created: "2024-02-01" },
  ];
  const score = (catalog_version: string, published = true, percentage_rated = 100) => ({
    id: catalog_version + "-score",
    catalog_version,
    published,
    percentage_rated,
    score_total: 72,
    score_max: 100,
    score_points: 72,
    rank: 2,
    score_agriculture: 50,
    score_buildings: 50,
    score_energy: 50,
    score_industry: 50,
    score_management: 50,
    score_transport: 50,
  });
  let missingRating = false;
  let rows = [score("first"), score("old"), score("current", true, 99)];
  const transport = cms(({ collection, query }) => {
    if (collection === "measure_catalog") {
      assert.equal(query.filter.hidden._eq, false);
      return versions;
    }
    if (collection === "municipalities") {
      return [{ id: "city", name: "City", slug: "city", status: "published", localteam_id: { id: "team" } }];
    }
    if (collection === "municipality_scores") {
      assert(query.fields.includes("catalog_version"));
      return rows.filter((entry) => query.filter.catalog_version._in.includes(entry.catalog_version));
    }
    if (collection === "measures")
      return [
        {
          id: "m",
          measure_id: "M",
          name: "Measure",
          slug: "measure",
          weight: 1,
          image: null,
          impact: null,
          feasibility_economical: null,
          feasibility_political: null,
        },
      ];
    if (collection === "ratings_measures") {
      if (missingRating) return [];
      assert.ok(query.fields.includes("assessment_edited_at"));
      assert.ok(!query.fields.includes("date_updated"));
      return [
        {
          id: "r",
          measure_id: "m",
          rating: 1,
          applicable: true,
          assessment_edited_at: "2026-01-01",
          date_updated: "2026-02-01",
        },
      ];
    }
    return [];
  });
  const { loadMunicipalityPageData } = load("server/utils/municipalityPageData.ts", {
    ...transport.dependencies,
    "./municipalityPreview": { verifyMunicipalityPreview: async () => true },
  });
  const read = (v?: string, token?: string) => loadMunicipalityPageData(transport.client, "city", v, token);
  const page = await read();
  assert.equal(page.selectedCatalogVersion.name, "beta");
  assert.equal(page.directusData.municipalityScore.id, "old-score");
  assert.equal(page.hasCurrentAssessment, false);
  assert.equal(page.directusData.ratingsBySector.unassigned[0].date_updated, "2026-01-01");
  for (const { collection, query } of transport.commands) {
    if (collection === "municipality_scores")
      assert.deepEqual(query.filter.catalog_version._in, ["current", "old", "first"]);
    if (collection === "measures") assert.equal(query.filter.catalog_version._eq, "old");
    if (collection === "ratings_measures") assert.equal(query.filter.measure_id.catalog_version._eq, "old");
    if (collection === "municipality_rating_updates") assert.equal(query.filter.score.id._eq, "old-score");
  }
  assert.equal((await read("v1.0")).selectedCatalogVersion.name, "beta");
  await assert.rejects(read("v1.0", "preview"), { statusCode: 404 });
  assert.deepEqual(transport.commands.at(-1)?.query.filter.catalog_version._in, ["current"]);
  rows = [score("old", false), score("future")];
  assert.deepEqual(plain((await read()).directusData), {});
  rows = [score("first"), score("current")];
  assert.equal((await read()).selectedCatalogVersion.name, "v1.0");
  const missing = await read("beta");
  assert.deepEqual(plain(missing.directusData), {});
  assert.equal(missing.selectedCatalogVersion.name, "beta");
  assert.equal(missing.hasCurrentAssessment, true);
  const historical = await read("alpha");
  assert.equal(historical.hasCurrentAssessment, true);
  assert.equal(historical.selectedCatalogVersion.name, "alpha");
  missingRating = true;
  const stale = await read();
  assert.deepEqual(plain(stale.directusData), {}, "An outdated completion flag cannot expose an incomplete profile");
  assert.equal(stale.hasCurrentAssessment, false);
  assert.equal((await read("alpha")).hasCurrentAssessment, true);
});

test("municipality public query accepts content locale without widening preview or unknown query access", async () => {
  const transport = cms(() => []);
  const { municipalityPageHandler } = load("server/utils/municipalityPageData.ts", {
    ...transport.dependencies,
    "./municipalityPreview": { verifyMunicipalityPreview: async () => false },
  });
  for (const locale of ["de-DE", "en-GB", "it-IT", "unsupported"]) {
    // With no catalogs the authorized lookup returns 404, proving locale passed query validation.
    await assert.rejects(
      () => municipalityPageHandler({ params: { slug: "city" }, query: { v: "v1.0", contentLocale: locale } }, false),
      { statusCode: 404 },
    );
  }
  assert.equal(transport.commands.length, 4);
  for (const query of [
    { contentLocale: ["en-GB", "it-IT"] },
    { contentLocale: "x".repeat(65) },
    { contentLocale: "en-GB", arbitrary: "value" },
    { preview: "token" },
  ])
    await assert.rejects(() => municipalityPageHandler({ params: { slug: "city" }, query }, false), {
      statusCode: 400,
    });
  await assert.rejects(
    () => municipalityPageHandler({ params: { slug: "city" }, query: { contentLocale: "it-IT" } }, true),
    { statusCode: 400 },
  );
  assert.equal(transport.commands.length, 4, "Invalid and preview locale queries must fail before CMS access");
});

test("area and catalogue callers share one pending public read and recover after an outage", async () => {
  let failing = true;
  const transport = cms(({ collection }) => {
    if (collection !== "measure_catalog") return [];
    if (failing) throw new Error("unavailable");
    return catalogs;
  });
  const first = { query: { ars: "110000000001" }, context: { publicCmsUnavailable: false } };
  const second = { context: { publicCmsUnavailable: false } };
  const data = load("server/utils/municipalityPageData.ts", {
    ...transport.dependencies,
    "./directusServerClient": {
      createDirectusServerClient: (event: typeof first) => {
        assert.equal(event, first);
        event.context.publicCmsUnavailable = failing;
        return transport.client;
      },
    },
    "./municipalityPreview": { verifyMunicipalityPreview: async () => false },
  });
  const route = load("server/api/public/area-municipalities.get.ts", {
    ...transport.dependencies,
    "../../utils/directusServerClient": {
      createDirectusServerClient: (event: typeof first) => {
        assert.equal(event, first);
        return transport.client;
      },
    },
    "../../utils/municipalityPageData": data,
  }).default;
  const results = await Promise.allSettled([route(first), data.readPublicCatalogs(second)]);
  assert.deepEqual(
    results.map(({ status }) => status),
    ["rejected", "rejected"],
  );
  assert.ok(first.context.publicCmsUnavailable && second.context.publicCmsUnavailable);
  assert.equal(transport.commands.length, 1);
  failing = false;
  assert.deepEqual(plain(await route(first)), { municipalities: [] });
  assert.equal(transport.commands.filter(({ collection }) => collection === "measure_catalog").length, 2);
});

test("area directory results cannot expose unverified scores or completion percentages", async () => {
  const route = load(
    "server/api/area-search.get.ts",
    {
      "~/server/utils/publicQuery": load("server/utils/publicQuery.ts", { h3 }),
    },
    {
      ...h3,
      fetchStadtlandzahl: async () => ({
        results: [
          {
            name: "Aachen",
            ars: "053340002000",
            prefix: "Stadt",
            level: 5,
            population: null,
            is_reasonable_for_municipal_rating: true,
            stadtlandklima_data_all: [
              { slug: "aachen", score_total: 33, percentage_rated: 80, measure_catalog_name: "v1.0" },
            ],
          },
        ],
      }),
    },
  );
  const result = await route.default({ query: { term: "Aachen" } });
  assert.deepEqual(plain(result[0].stadtlandklimaDataAll), [
    { slug: "aachen", scoreTotal: null, percentageRated: null, measureCatalogName: "v1.0" },
  ]);
});

test("search, list and neighbouring area reads agree on Aachen and hide locked artwork", async () => {
  const town = {
    id: "city",
    name: "Aachen",
    ars: "053340002002",
    slug: "aachen",
    image: "photo",
    image_credits: "credits",
  };
  const transport = cms(({ collection }) => (collection === "municipalities" ? [town] : []));
  for (const route of ["area-municipalities", "municipalities"]) {
    const read = load(`server/api/public/${route}.get.ts`, {
      ...transport.dependencies,
      "~/server/utils/publicQuery": load("server/utils/publicQuery.ts", { h3 }),
      "../../utils/publicItems": { readPublicItems: async () => [] },
      "../../utils/municipalityPageData": {
        readPublicCatalogs: async () => catalogs,
        catalogForRequest: () => catalogs[0],
      },
    }).default;
    const result = await read({ query: { ars: "053340002000", search: "Aachen" } });
    const municipality = result.municipalities[0];
    assert.equal(municipality.ars, "053340002000");
    assert.equal(municipality.image, null);
    assert.equal(municipality.image_credits, null);
  }
  assert.deepEqual(transport.commands[0]!.query.filter._or[0].ars._in, ["053340002000", "053340002002"]);
});

test("explicit area lookups expose only team presence for draft municipalities, including ARS aliases", async () => {
  const transport = cms(({ query }) => {
    if (query.filter.status._eq === "published") return [];
    assert.deepEqual(plain(query.fields), ["ars"]);
    assert.deepEqual(plain(query.filter.ars._in), ["120610112000", "120610112112"]);
    assert.deepEqual(plain(query.filter.localteam_id), { _nnull: true });
    return [{ ars: "120610112112", name: "private", localteam_id: "secret", slug: "hidden" }];
  });
  const route = load("server/api/public/area-municipalities.get.ts", {
    ...transport.dependencies,
    "../../utils/municipalityPageData": {
      readPublicCatalogs: async () => catalogs,
      catalogForRequest: () => catalogs[0],
    },
  }).default;
  assert.deepEqual(plain(await route({ query: { ars: "120610112000" } })), {
    municipalities: [],
    teamAreas: ["120610112000"],
  });
  assert.deepEqual(plain(await route({ query: { arsPrefix: "12" } })), { municipalities: [] });
});

test("area enrichment joins municipality scores, keeps catalog metadata and prefers the requested catalog", async () => {
  const transport = cms(({ collection }) =>
    collection === "municipalities"
      ? [{ id: "city", name: "City", ars: "110000000001", slug: "city" }]
      : [
          { municipality: "city", published: true, score_total: 40, catalog_version: "old-id" },
          { municipality: "city", published: true, score_total: 75, catalog_version: "current-id" },
        ],
  );
  const route = load("server/api/public/area-municipalities.get.ts", {
    ...transport.dependencies,
    "../../utils/municipalityPageData": {
      readPublicCatalogs: async () => catalogs,
      catalogForRequest: (_catalogs: Row[], name: string) => catalogs.find((c) => c.name === name) ?? catalogs[0],
    },
  });
  const result = await route.default({ query: { ars: "110000000001", slugs: "city", arsPrefix: "11", v: "v1.0" } });
  const selection = transport.commands.find((c) => c.collection === "municipalities")!.query.filter;
  assert.deepEqual(selection, {
    status: { _eq: "published" },
    _or: [{ ars: { _in: ["110000000001"] } }, { slug: { _in: ["city"] } }],
    ars: { _starts_with: "11" },
  });
  assert.deepEqual(plain(result.municipalities[0].scores.map((s: Row) => s.catalog_version.name)), ["v1.0", "beta"]);
  assert.equal(result.municipalities[0].scores[0].score_total, 75);
  const query = transport.commands.find((c) => c.collection === "municipality_scores")!.query;
  assert.deepEqual(query.filter.municipality, { _in: ["city"] });
  assert.equal(query.filter.percentage_rated._gte, 100);
  assert.equal(query.filter.published._eq, true);
  assert.ok(!("localteam_id" in query.filter));
  await assert.rejects(() => route.default({ query: { ars: "invalid" } }), { statusCode: 400 });
});

// Use real Vue reactivity; replace only the external SLZ and HTTP transports.
const frontendRequire = createRequire(new URL("../../../src/frontend/package.json", import.meta.url));
const vue = frontendRequire("vue");

test("nearby cards batch by ARS, preserve order, cancel obsolete loads and distinguish missing data from outages", async () => {
  const areas = ["110000000001", "110000000002", "110000000003"].map((ars) => ({ ars, name: ars, prefix: "Stadt" }));
  const failures: string[] = [];
  const batches: string[] = [];
  const signals: AbortSignal[] = [];
  let release!: () => void;
  const paused = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { useNearbyMunicipalities } = load(
    "composables/useNearbyMunicipalities.ts",
    {
      "~/shared/contracts/geometry": frontendRequire("./shared/contracts/geometry.ts"),
      "~/shared/securityLog": { clientFailure: (event: string) => failures.push(event) },
    },
    {
      AbortController,
      ref: vue.ref,
      watch: vue.watch,
      onMounted: (run: () => void) => run(),
      useRuntimeConfig: () => ({ public: { stadtlandzahlBaseUrl: "/proxy" } }),
      $fetch: async (path: string, options: Row) => {
        assert.equal(options.retry, 0);
        if (path.startsWith("/proxy/")) {
          signals.push(options.signal);
          if (path.includes("/pending/")) await paused;
          return { bordering_municipalities: [...areas, areas[0]] };
        }
        assert.equal(path, "/api/public/area-municipalities");
        assert.equal(options.query.ars, areas.map(({ ars }) => ars).join(","));
        batches.push(options.query.v);
        if (options.query.v === "unavailable") throw new Error("unavailable");
        return {
          municipalities: [
            { ...areas[1], id: "team", localteam_id: "active" },
            {
              ...areas[0],
              id: "complete",
              slug: "city",
              scores: [
                { catalog_version: catalogs[1], published: true, percentage_rated: 100, score_total: 20 },
                { catalog_version: catalogs[0], published: true, percentage_rated: 100, score_total: 75 },
              ],
            },
          ],
        };
      },
    },
  );
  const props = vue.reactive({ ars: "first", catalogVersionName: "v1.0", catalogVersionId: "current-id" });
  const scope = vue.effectScope();
  const state = scope.run(() => useNearbyMunicipalities(props));
  const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
  await settle();
  assert.deepEqual(plain(state.nearbyAreas.value.map((row: Row) => row.ctaType)), ["complete", "in-progress", "none"]);
  assert.equal(state.nearbyAreas.value[0].scoreTotal, 75);
  props.ars = "pending";
  await settle();
  assert.equal(state.nearbyAreas.value.length, 3);
  props.ars = "next";
  props.catalogVersionName = "unavailable";
  await settle();
  assert.equal(signals[1]?.aborted, true);
  release();
  await settle();
  assert.deepEqual(batches, ["v1.0", "unavailable"]);
  assert.equal(state.nearbyAreas.value[0].ctaType, "unknown");
  assert.equal(state.loading.value, false);
  assert.deepEqual(failures, ["app.components.NearbyMunicipalitiesCarousel.failed"]);
  scope.stop();
  assert.equal(signals[2]?.aborted, true);
});

function chartHarness(stored: Row, scores: Row[] = []) {
  const transport = cms(() => [{ entity_type: "pages", entity_uuid: "page", field_name: "content" }]);
  const reads: Command[] = [];
  const route = load("server/api/public/chart-data/[uuid].get.ts", {
    ...transport.dependencies,
    zod: frontendRequire("zod"),
    "../../../../shared/vegaQuery": { defaultVegaQuery: JSON.stringify(stored) },
    "../../../utils/municipalityPageData": { publicMeasureFields: ["id", "name"] },
    "../../../utils/publicBlocks": {
      readPublicBlocks: async () => [{ uuid: "chart", bundle: "vega_chart", props: { query: JSON.stringify(stored) } }],
    },
    "../../../utils/publicItems": {
      readPublicItems: async (collection: string, query: Row) => {
        reads.push({ collection, query: plain(query) });
        return collection === "municipality_scores" ? scores : [{ rating: 0.75 }];
      },
    },
  });
  return {
    reads,
    run: () => route.default({ params: { uuid: "chart" }, query: { collection: "directus_users", fields: "*" } }),
  };
}

test("stored chart queries reject private collections and fields before querying data", async () => {
  for (const stored of [
    { collection: "directus_users", query: { fields: ["email"] } },
    { collection: "municipalities", query: { fields: ["preview_token"] } },
    { collection: "municipality_scores", query: { fields: ["*"] } },
  ]) {
    const harness = chartHarness(stored);
    await assert.rejects(harness.run, { statusCode: 400 });
    assert.equal(harness.reads.length, 0);
  }
});

test("chart ratings join publication coverage to the same catalog and ignore request-supplied queries", async () => {
  const harness = chartHarness(
    { collection: "ratings_measures", query: { fields: ["rating"], filter: { rating: { _gte: 0 } }, limit: -1 } },
    [
      { catalog_version: "current-id", municipality: { localteam_id: "current-team" } },
      { catalog_version: "old-id", municipality: { localteam_id: "old-team" } },
    ],
  );
  assert.deepEqual(plain(await harness.run()), [{ rating: 0.75 }]);
  assert.equal(harness.reads[0]!.query.filter.published._eq, true);
  assert.equal(harness.reads[0]!.query.filter.percentage_rated._gte, 100);
  const filter = harness.reads[1]!.query.filter._and[1];
  assert.equal(filter.status._eq, "published");
  assert.equal(filter.approved._eq, true);
  assert.deepEqual(filter._or, [
    { measure_id: { catalog_version: { _eq: "current-id" } }, localteam_id: { _in: ["current-team"] } },
    { measure_id: { catalog_version: { _eq: "old-id" } }, localteam_id: { _in: ["old-team"] } },
  ]);
  const unpublished = chartHarness({ collection: "ratings_measures", query: { fields: ["rating"] } });
  assert.deepEqual(plain(await unpublished.run()), []);
  assert.equal(unpublished.reads.length, 1, "No rating read without published coverage");
});

function areaSearchHarness(scores: Row[], upstreamFails = false) {
  let pending: Promise<void> = Promise.resolve();
  const requests: Row[] = [];
  const area = {
    name: "Berlin",
    ars: "110000000001",
    level: 2,
    isReasonableForMunicipalRating: true,
    stadtlandklimaDataAll: [
      { measureCatalogName: "v1.0", slug: "berlin", scoreTotal: 75 },
      { measureCatalogName: "beta", slug: "berlin", scoreTotal: 40 },
    ],
  };
  const { useAreaSearch } = load(
    "composables/useAreaSearch.ts",
    {
      "~/shared/contracts/search": searchContracts,
      vue,
      "lodash/debounce.js": (callback: (...args: unknown[]) => Promise<void>) =>
        Object.assign(
          (...args: unknown[]) => {
            pending = callback(...args);
          },
          { cancel() {} },
        ),
      "~/shared/utils": { getScorePercentageColor: () => "rating-3", getStateFromArs: () => "Berlin" },
      "~/shared/municipality-score-publishing": {
        isMunicipalityScoreComplete: (score: Row) => score.published === true && Number(score.percentage_rated) >= 100,
      },
    },
    {
      useNuxtApp: () => ({
        $stadtlandzahlAPI: {
          searchAdministrativeAreas: async () => {
            if (upstreamFails) throw new Error("SLZ unavailable");
            return [area];
          },
        },
      }),
      $fetch: async (path: string, options: Row) => {
        requests.push({ path, ...plain(options) });
        return {
          municipalities: [{ id: "city", name: "Berlin", ars: area.ars, slug: "berlin", localteam_id: "team", scores }],
        };
      },
    },
  );
  const catalogId = vue.ref("current-id");
  const catalogName = vue.ref("v1.0");
  const search = useAreaSearch({ statusCatalogVersionId: catalogId, catalogVersionName: catalogName });
  return {
    search,
    requests,
    catalogName,
    catalogId,
    run: async () => {
      search.search("Berlin");
      await pending;
    },
  };
}

test("area search passes the selected catalogue name and classifies current and older complete published assessments", async () => {
  const harness = areaSearchHarness([
    { catalog_version: { id: "old-id", name: "beta" }, published: true, percentage_rated: 100, score_total: 40 },
    { catalog_version: { id: "current-id", name: "v1.0" }, published: true, percentage_rated: 100, score_total: 75 },
  ]);
  await harness.run();
  assert.equal(harness.requests[0]?.query.v, "v1.0");
  assert.equal(harness.search.results.value[0].ctaType, "complete");
  assert.equal(harness.search.results.value[0].scoreDisplay, "75%");
  harness.catalogId.value = "old-id";
  harness.catalogName.value = "beta";
  assert.equal(
    harness.search.results.value[0].scoreDisplay,
    "40%",
    "Catalog changes reclassify the cached public scores without a second search",
  );
  await harness.run();
  assert.equal(harness.requests[1]?.query.v, "beta");
  assert.equal(harness.search.results.value[0].scoreDisplay, "40%");
});

test("area search distinguishes outdated, in-progress and unavailable external data without misreporting completion", async () => {
  for (const [scores, expected] of [
    [[], "in-progress"],
    [[{ catalog_version: { id: "old-id", name: "beta" }, published: true, percentage_rated: 100 }], "outdated"],
    [[{ catalog_version: { id: "current-id", name: "v1.0" }, published: true, percentage_rated: 50 }], "in-progress"],
    [[{ catalog_version: { id: "current-id", name: "v1.0" }, published: false, percentage_rated: 100 }], "in-progress"],
  ] as const) {
    const harness = areaSearchHarness([...scores]);
    await harness.run();
    assert.equal(harness.search.results.value[0].ctaType, expected);
  }
  const unavailable = areaSearchHarness([], true);
  await unavailable.run();
  assert.equal(unavailable.search.results.value.length, 0);
  assert.equal(unavailable.search.isLoading.value, false);
});

test("site layout reads the navigation singleton, retains nested links and strips private fields", async () => {
  const transport = cms((command) => {
    if (command.collection === "website_settings") throw new Error("Singleton unavailable before import");
    if (command.collection === "navigation_config") {
      assert.equal((command as Row).singleton, true);
      return {
        header_items: [
          {
            id: "nav",
            label: "Start",
            link_type: "page",
            page_slug: "start",
            icon: "location_city",
            text_color: "#006e94",
            text_color_dark: "#B7ECFA",
            children: [
              { id: "child", label: "Child", icon: "mdi:leaf", text_color: "#337733", private: "secret" },
              { id: "bad", icon: "<svg>", text_color: "red;display:none", text_color_dark: "url(secret)" },
            ],
          },
        ],
        footer_columns: [],
      };
    }
    assert.equal(command.collection, "pages");
    assert.ok(!command.query.fields.includes("contents"));
    assert.ok(command.query.fields.includes("menus"));
    assert.ok(command.query.fields.includes("icon_svg"));
    return [
      {
        id: "p",
        slug: "start",
        name: "Start",
        contents: "secret",
        sort_order: 1,
        menus: ["main", "dock"],
        icon_svg: '<svg viewBox="0 0 24 24"><path d="M0 0h24v24z" /></svg>',
        private: "secret",
      },
    ];
  });
  const route = load("server/api/public/site-layout.get.ts", transport.dependencies).default;
  const [first, second] = await Promise.all([route({}), route({})]);
  assert.equal(transport.commands.length, 3);
  first.pages[0].menus.length = 0;
  const result = plain(second);
  const item = result.navigationConfig.header_items[0];
  assert.equal(item.icon, "material-symbols:location-city");
  assert.equal(item.text_color, "#006e94");
  assert.equal(item.text_color_dark, "#B7ECFA");
  assert.equal(item.children[0].label, "Child");
  assert.equal(item.children[0].icon, "mdi:leaf");
  assert.equal(item.children[0].text_color, "#337733");
  assert.equal(item.children[1].icon, null);
  assert.equal(item.children[1].text_color, null);
  assert.equal(item.children[1].text_color_dark, null);
  assert.equal(result.websiteSettings, null);
  assert.equal(result.municipalities, undefined);
  assert.equal(result.pages[0].contents, undefined);
  assert.deepEqual(result.pages[0].menus, ["main", "dock"]);
  assert.match(result.pages[0].icon_svg, /viewBox/);
  assert.doesNotMatch(JSON.stringify(result), /secret|private|preview_token/);
});

test("site layout projects website settings and rejects private logos and unsafe overrides", async () => {
  let headerColor = "blue";
  const logo = { id: "dd9b09b2-2183-4f34-814f-a709b8c17a3b", type: "image/svg+xml" };
  const transport = cms((command) => {
    if (command.collection === "pages") return [];
    if (command.collection === "navigation_config") return {};
    return {
      footer_address: "  Club\nStreet  ",
      footer_board_en: "Chair",
      footer_bank_details: "   ",
      footer_copyright: "© Club",
      footer_copyright_url: "javascript:alert(1)",
      header_color: headerColor,
      footer_color: "url(https://example.org)",
      logo: { ...logo, folder: { name: "public" } },
      logo_dark: { ...logo, folder: { name: "private" } },
      internal: "secret",
    };
  });
  const route = load("server/api/public/site-layout.get.ts", transport.dependencies).default;
  const { websiteSettings } = plain(await route({}));
  const read = transport.commands.find(({ collection }) => collection === "website_settings");
  assert.equal((read as Row).singleton, true);
  assert.ok(read?.query.fields.includes("logo.folder.name"));
  assert.ok(!read?.query.fields.includes("*"));
  assert.deepEqual(websiteSettings, {
    footer_address: "Club\nStreet",
    footer_bank_details: null,
    footer_board: null,
    footer_board_en: "Chair",
    footer_board_it: null,
    footer_copyright: "© Club",
    footer_copyright_url: null,
    logo: logo.id,
    logo_dark: null,
    header_color: "blue",
    footer_color: null,
  });
  headerColor = "neutral";
  assert.equal((await route({})).websiteSettings.header_color, "neutral");
});

test("social previews render Nitro byte arrays as a visible logo and six sector outlines", async () => {
  const globals = {
    Buffer,
    useStorage: (mount: string) => ({
      getItemRaw: (key: string) => {
        const dir = mount === "assets:share-brand" ? "assets/images" : "public/icons";
        return new Uint8Array(readFileSync(new URL(`../../../src/frontend/${dir}/${key}`, import.meta.url)));
      },
    }),
  };
  const assets = load(
    "server/utils/jobShareAssets.ts",
    {
      sharp: frontend("sharp"),
      "node:fs/promises": frontend("node:fs/promises"),
      "node:path": frontend("node:path"),
      "node:os": frontend("node:os"),
    },
    globals,
  );
  const { sectorArtwork, sendSocialImage } = load(
    "server/utils/socialRenderer.ts",
    {
      "node:crypto": frontend("node:crypto"),
      "@resvg/resvg-js": frontend("@resvg/resvg-js"),
      h3: { ...h3, getHeader: () => undefined },
      "./jobShareImageCache": frontend("./server/utils/jobShareImageCache.ts"),
      "./jobShareAssets": {
        ...assets,
        shareRaster: async () => undefined,
        shareFont: (name: string) => frontend.resolve(`./server/assets/fonts/${name}.ttf`),
      },
      "./socialArtwork": frontend("./server/utils/socialArtwork.ts"),
    },
    globals,
  );
  const slugs = ["energy", "transport", "agriculture", "industry", "buildings", "management"];
  const sectors = await Promise.all(
    slugs.map(async (slug, index) => ({
      label: slug,
      score: 50,
      icon: await sectorArtwork({ slug, icon_dark: index ? "unavailable" : null }),
    })),
  );
  const png = await sendSocialImage(
    {},
    {
      section: "municipalities",
      title: "Karlsruhe",
      assessment: { percent: "50 %", sectors },
    },
  );
  const image = frontend("sharp")(png);
  async function hasInk(left: number, top: number, width: number, height: number) {
    const pixels: Buffer = await image.clone().extract({ left, top, width, height }).greyscale().raw().toBuffer();
    return pixels.filter((value) => value < 100).length > 100;
  }
  assert.ok(await hasInk(56, 48, 266, 94), "SLK logo");
  const { polarRingLayout } = frontend("./utils/polarRing.ts");
  const slots = polarRingLayout(
    slugs.map((label) => ({ label, mask: true })),
    () => 30,
  );
  for (const [index, { icon }] of slots.entries()) {
    const size = Math.floor(icon.size * 1.66875);
    assert.ok(
      await hasInk(618 + Math.round(icon.x * 1.66875), 48 + Math.round(icon.y * 1.66875), size, size),
      slugs[index],
    );
  }
});

test("municipality social image returns 429 before reading or rendering", async () => {
  const { default: handler } = load("server/api/public/municipalities/[slug]/social-image.get.ts", {
    h3,
    "~/server/utils/municipalityPageData": {
      loadMunicipalityPageData: () => assert.fail("Read after rate-limit denial"),
    },
    "~/server/utils/directusServerClient": {
      createDirectusServerClient: () => assert.fail("Opened CMS client after rate-limit denial"),
    },
    "~/server/utils/rateLimit": { rateLimit: async () => false },
    "~/server/utils/publicQuery": {},
    "~/server/utils/socialRenderer": {},
    "~/shared/socialPreview": {},
    "~/shared/seoMessages": {},
    "~/shared/municipality-score-publishing": {},
  });
  await assert.rejects(handler({ params: { slug: "city" } }), { statusCode: 429 });
});

test("page social images reject excessive, private and arbitrary requests before reading data", async () => {
  let allowed = false;
  const { default: handler } = load("server/api/public/social-image.get.ts", {
    h3,
    "~/server/utils/rateLimit": { rateLimit: async () => allowed },
    "~/server/utils/publicQuery": load("server/utils/publicQuery.ts", { h3 }),
    "~/shared/i18n": { locales: ["de-DE", "en-GB", "it-IT"] },
    "~/shared/socialPreview": frontend("./shared/socialPreview.ts"),
    "~/server/utils/socialContent": { socialContent: () => assert.fail("Unexpected data read") },
    "~/server/utils/socialRenderer": { sendSocialImage: () => assert.fail("Unexpected render") },
  });
  const path = "/news/example";
  await assert.rejects(handler({ query: { path } }), { statusCode: 429 });
  allowed = true;
  for (const query of [
    { path, lang: ["it-IT", "en-GB"] },
    { path, lang: "xx" },
    { path, v: "draft" },
    { path, preview: "secret" },
    { path, url: "https://other.invalid" },
    { path: "/elections/thesen/private" },
    { path: "//example.org" },
    { path: "/news" },
  ]) {
    await assert.rejects(handler({ query }), { statusCode: 400 });
  }
});

test("fixed public reads share one attempt, propagate CMS outages and discard failed and successful results", async () => {
  let calls = 0;
  const read = coalescePublicRead(async (event) => {
    if (++calls === 1) {
      event.context.publicCmsUnavailable = true;
      throw new Error("unavailable");
    }
    return [{ name: "original" }];
  });
  const a = { context: { publicCmsUnavailable: false } };
  const b = { context: { publicCmsUnavailable: false } };
  const results = await Promise.allSettled([read(a as never), read(b as never)]);
  assert.deepEqual(
    results.map((result) => result.status),
    ["rejected", "rejected"],
  );
  assert.ok(a.context.publicCmsUnavailable && b.context.publicCmsUnavailable);
  const [first, second] = await Promise.all([read(a as never), read(b as never)]);
  assert.equal(calls, 2);
  first[0]!.name = "translated";
  assert.equal(second[0]!.name, "original");
  await read(a as never);
  assert.equal(calls, 3);
});

test("only unfiltered measures share a read and each version, search or sector uses its own query", async () => {
  const transport = cms(() => []);
  const route = load("server/api/public/measures.get.ts", {
    ...transport.dependencies,
    "~/server/utils/publicQuery": load("server/utils/publicQuery.ts", { h3 }),
    "../../utils/municipalityPageData": {
      readPublicCatalogs: async () => catalogs,
      catalogForRequest: (_: unknown, name?: string) => (name ? catalogs[1] : catalogs[0]),
      publicMeasureFields: ["id", "name"],
    },
  }).default;
  const queries = [{}, { contentLocale: "it-IT" }, { v: "beta" }, { search: "solar" }, { sector: "energy" }];
  await Promise.all(queries.map((query) => route({ query, context: {} })));
  assert.equal(transport.commands.length, 4);
  const filters = transport.commands.map(({ query }) => query.filter);
  assert.equal(filters.filter((filter) => filter.catalog_version._eq === "old-id").length, 1);
  assert.equal(filters.filter((filter) => filter._or?.[0]?.name?._contains === "solar").length, 1);
  assert.equal(filters.filter((filter) => filter.sector_id?.slug?._eq === "energy").length, 1);
});

test("landing page shares a published count and three cards per feed without loading full lists", async () => {
  let total: number | string = "37";
  const transport = cms(({ collection }) => {
    if (collection === "measures") return [{ count: { id: total } }];
    return [
      {
        id: collection === "articles" ? 7 : "news-id",
        title: "Card",
        slug: "card",
        image: { id: "img", type: "image/png", private: true },
        extra: "private",
      },
    ];
  });
  let allowed = true;
  const route = load("server/api/public/landing-page.get.ts", {
    ...transport.dependencies,
    "@directus/sdk": {
      ...transport.dependencies["@directus/sdk"],
      aggregate: transport.dependencies["@directus/sdk"].readItems,
    },
    "~/shared/contracts/content": contentContracts,
    "../../utils/parseCms": load("server/utils/parseCms.ts", { h3, zod: frontend("zod") }),
    "../../utils/rateLimit": { rateLimit: async (_: unknown, key: string) => allowed && key === "landing-page" },
    "../../utils/municipalityPageData": {
      readPublicCatalogs: async () => catalogs,
      catalogForRequest: () => catalogs[0],
    },
  }).default;
  const [a, b] = await Promise.all([route({ context: {} }), route({ context: {} })]);
  assert.equal(a.measureCount, 37);
  assert.equal(a.catalog, catalogs[0]!.name);
  assert.equal(a.projects[0].id, 7);
  assert.equal(a.news[0].id, "news-id");
  assert.ok(!JSON.stringify(a).includes("private"));
  a.news[0].title = "Translated";
  assert.equal(b.news[0].title, "Card");
  const [count, projects, news] = transport.commands;
  assert.equal(transport.commands.length, 3);
  assert.deepEqual(count!.query, {
    aggregate: { count: ["id"] },
    query: { filter: { catalog_version: { _eq: catalogs[0]!.id }, status: { _eq: "published" } } },
  });
  for (const command of [projects!, news!]) {
    assert.equal(command.query.limit, 3);
    assert.equal(command.query.filter.status._eq, "published");
    assert.deepEqual(command.query.fields, ["id", "slug", "title", { image: ["id", "type"] }]);
  }
  assert.deepEqual(news!.query.sort, ["-date_published", "-date_created"]);
  assert.deepEqual(projects!.query.sort, ["-date_created"]);
  assert.equal(news!.query.filter.is_tour_redirect._eq, false);
  allowed = false;
  await assert.rejects(route({ context: {} }), { statusCode: 429 });
  assert.equal(transport.commands.length, 3);
  allowed = true;
  total = 0;
  assert.equal((await route({ context: {} })).measureCount, 0);
  total = "";
  await assert.rejects(route({ context: {} }), { statusCode: 502 });
});

test("social content uses public area labels, visible products and published tour covers only", async () => {
  const assets: string[] = [];
  const data: Row = {
    "/api/area-by-slug": { name: "München", prefix: "Stadt" },
    "/api/public/measures/solar": { measure: { name: "Solar", image: "teaser", sectorDetails: { title: "Energie" } } },
    "/api/public/area-municipalities": {
      municipalities: [{ slug: "city", status: "published", name: "Berlin", image: "berlin" }],
    },
    "/api/public/data-page-config": { config: { collection_ids: ["secret"] } },
    "/api/public/tour-detail": { series: { id: "tour", title: "Tour" } },
    "/api/public/tour-stops-by-tour": {
      stops: [
        {
          slug: "city",
          title: "City",
          report_status: "draft",
          report_title: "Private",
          image: "private",
          itinerary_image: "public",
        },
      ],
    },
  };
  const { socialContent } = load(
    "server/utils/socialContent.ts",
    {
      h3,
      "../../shared/staticSearchMessages": frontend("./shared/staticSearchMessages.ts"),
      "../../shared/seoMessages": frontend("./shared/seoMessages.ts"),
      "../../shared/contracts/sectors": frontend("./shared/contracts/sectors.ts"),
      "../../shared/contracts/slz": frontend("./shared/contracts/slz.ts"),
      "../../shared/seo": { metadataText: (s: string) => s, socialAssetId: (id: string) => id },
      "../../utils/dataPageVisibility": frontend("./utils/dataPageVisibility.ts"),
      "./stadtlandzahl": {
        fetchStadtlandzahl: async () => ({ id: "wind", title: { "en-US": "Wind energy" }, description: {} }),
      },
      "./jobShareAssets": {
        shareRaster: (id: string) => {
          assets.push(id);
          return Buffer.from(id);
        },
      },
      "./directusServerClient": {},
      "./wahlcheckRoute": {},
    },
    { $fetch: async (path: string) => data[path], encodeURIComponent },
  );
  const area = { kind: "data", slug: "city" };
  assert.equal((await socialContent(area, "de-DE")).title, "München");
  assert.equal((await socialContent({ ...area, child: "wind" }, "en-GB")).title, "Wind energy");
  await assert.rejects(socialContent({ ...area, child: "secret" }, "de-DE"), { statusCode: 404 });
  assert.equal((await socialContent({ kind: "tour", slug: "tour", child: "city" }, "de-DE")).title, "City");
  const measure = await socialContent({ kind: "measures", slug: "solar" }, "de-DE");
  assert.equal(measure.caption, "Maßnahme · Energie");
  assert.equal(measure.photo, "data:image/png;base64," + Buffer.from("teaser").toString("base64"));
  const city = await socialContent({ kind: "municipalities", slug: "city" }, "de-DE");
  assert.equal(city.title, "Berlin");
  assert.equal(city.photo, "data:image/png;base64," + Buffer.from("berlin").toString("base64"));
  assert.deepEqual(assets, ["public", "teaser", "berlin"]);
});

function largeFilterClient(lookup: (collection: string, query: Row, method: string) => Row[]) {
  // Exercise the locked SDK's actual serialization, replacing only the network.
  const sdk = frontend(
    "@directus/sdk",
  ) as typeof import("../../../src/frontend/node_modules/@directus/sdk/dist/index.js");
  const client = sdk
    .createDirectus("http://cms.test", {
      globals: {
        fetch: async (input, init) => {
          const url = new URL(String(input));
          const method = init?.method ?? "GET";
          const query =
            method === "SEARCH" ? JSON.parse(String(init?.body)).query : Object.fromEntries(url.searchParams);
          assert.equal(url.origin, "http://cms.test");
          assert.ok(Buffer.byteLength(url.pathname + url.search) < 16384, "CMS request target exceeds the HTTP budget");
          if (method === "SEARCH") assert.equal(url.search, "");
          return Response.json({ data: lookup(url.pathname, query, method) });
        },
      },
    })
    .with(sdk.rest());
  return {
    h3,
    "@directus/sdk": sdk,
    "./directusServerClient": { createDirectusServerClient: () => client },
    "../../../utils/directusServerClient": { createDirectusServerClient: () => client },
    "../../utils/directusServerClient": { createDirectusServerClient: () => client },
  };
}

const teamKeys = Array.from({ length: 400 }, (_, i) => "10000000-0000-4000-8000-" + String(i).padStart(12, "0"));

test("large comparison filters travel in a private SEARCH body with the exact eligible teams", async () => {
  const measureId = "11111111-1111-4111-8111-111111111111";
  const methods: string[] = [];
  const deps = largeFilterClient((path, query, method) => {
    methods.push(method);
    if (path === "/items/measures") return [{ id: measureId, catalog_version: "current-id" }];
    if (path === "/items/municipality_scores") {
      const filter = JSON.parse(query.filter);
      assert.equal(filter.catalog_version._eq, "current-id");
      assert.equal(filter.municipality.status._eq, "published");
      assert.equal(filter.published._eq, true);
      assert.equal(filter.percentage_rated._gte, 100);
      return [...teamKeys, "incomplete"]
        .map((team, i) => ({
          catalog_version: "current-id",
          percentage_rated: team === "incomplete" ? 99 : 100,
          published: true,
          municipality: {
            id: String(i),
            name: "City " + i,
            status: "published",
            slug: "city-" + i,
            localteam_id: team,
          },
        }))
        .filter((row) => row.percentage_rated >= filter.percentage_rated._gte);
    }
    assert.equal(path, "/items/ratings_measures");
    assert.deepEqual(query, {
      fields: ["rating", "applicable", "localteam_id"],
      filter: {
        measure_id: { _eq: measureId },
        localteam_id: { _in: teamKeys },
        status: { _eq: "published" },
        approved: { _eq: true },
        measure_published: { _eq: true },
      },
      limit: 10001,
    });
    return [{ localteam_id: teamKeys.at(-1), rating: 0.75, applicable: true }];
  });
  const route = load("server/api/public/measure-ratings.get.ts", deps).default;
  const result = await route({ query: { measureId } });
  assert.equal(result.ratings[0].localteam_id.municipality_id[0].slug, "city-399");
  assert.deepEqual(methods, ["GET", "GET", "SEARCH"]);
});

test("large paged filters preserve the same projection, publication checks, offsets and overflow detection", async () => {
  const offsets: number[] = [];
  const filter = { published: { _eq: true }, municipality: { _in: teamKeys } };
  const rows = Array.from({ length: 1001 }, (_, id) => ({ id }));
  const deps = largeFilterClient((path, query, method) => {
    assert.equal(path, "/items/municipality_scores");
    assert.equal(method, "SEARCH");
    assert.deepEqual(query.fields, ["id"]);
    assert.deepEqual(query.filter, filter);
    assert.deepEqual(query.sort, ["id"]);
    offsets.push(query.offset);
    return rows.slice(query.offset, query.offset + query.limit);
  });
  const { readPublicItems } = load("server/utils/publicItems.ts", deps);
  const fields = ["id"];
  assert.deepEqual(plain(await readPublicItems("municipality_scores", { fields, filter })), rows);
  await assert.rejects(() => readPublicItems("municipality_scores", { fields, filter }, 1000), { statusCode: 502 });
  assert.deepEqual(offsets, [0, 1000, 0, 1000]);
});

test("an area prefix producing hundreds of municipalities keeps the full public score filter", async () => {
  const catalog = { id: "current", name: "v1", isCurrentFrontend: true };
  const deps = largeFilterClient((path, query, method) => {
    if (path === "/items/municipalities") {
      assert.equal(method, "GET");
      assert.deepEqual(JSON.parse(query.filter), { status: { _eq: "published" }, ars: { _starts_with: "05" } });
      return teamKeys.map((id, i) => ({ id, name: "Town " + i, slug: "town-" + i, status: "published" }));
    }
    assert.equal(method, "SEARCH");
    assert.equal(path, "/items/municipality_scores");
    assert.deepEqual(query.filter, {
      municipality: { _in: teamKeys },
      catalog_version: { _in: [catalog.id] },
      published: { _eq: true },
      percentage_rated: { _gte: 100 },
    });
    assert.equal(query.limit, 10001);
    return [
      {
        municipality: teamKeys.at(-1),
        catalog_version: catalog.id,
        published: true,
        percentage_rated: 100,
        score_total: 75,
      },
    ];
  });
  const route = load("server/api/public/area-municipalities.get.ts", {
    ...deps,
    "../../utils/municipalityPageData": { readPublicCatalogs: async () => [catalog], catalogForRequest: () => catalog },
  }).default;
  const { municipalities } = await route({ query: { arsPrefix: "05" } });
  assert.equal(municipalities.length, 400);
  assert.equal(municipalities.at(-1).scores[0].score_total, 75);
});

test("limited public charts keep the stored projection, limit and eligible team pairs in the CMS body", async () => {
  const stored = { collection: "ratings_measures", query: { fields: ["rating"], limit: 5 } };
  const deps = largeFilterClient((path, query, method) => {
    assert.equal(path, "/items/ratings_measures");
    assert.equal(method, "SEARCH");
    assert.equal(query.limit, 5);
    assert.deepEqual(query.fields, ["rating"]);
    const filter = query.filter._and[1];
    assert.equal(filter.approved._eq, true);
    assert.equal(filter.status._eq, "published");
    assert.equal(filter.measure_published._eq, true);
    assert.deepEqual(
      filter._or,
      ["old", "current"].map((id, i) => ({
        measure_id: { catalog_version: { _eq: id } },
        localteam_id: { _in: teamKeys.slice(200 * i, 200 * (i + 1)) },
      })),
    );
    return [{ rating: 0.5 }];
  });
  const route = load("server/api/public/chart-data/[uuid].get.ts", {
    ...deps,
    zod: frontendRequire("zod"),
    "../../../../shared/vegaQuery": { defaultVegaQuery: JSON.stringify(stored) },
    "../../../utils/municipalityPageData": { publicMeasureFields: ["id", "name"] },
    "../../../utils/publicBlocks": {
      readPublicBlocks: async () => [{ uuid: "chart", bundle: "vega_chart", props: { query: JSON.stringify(stored) } }],
    },
    "../../../utils/publicItems": {
      readPublicItems: async () =>
        teamKeys.map((id, i) => ({ catalog_version: i < 200 ? "old" : "current", municipality: { localteam_id: id } })),
    },
  }).default;
  assert.deepEqual(
    plain(await route({ params: { uuid: "chart" }, query: { entityType: "pages", entityUuid: "page" } })),
    [{ rating: 0.5 }],
  );
});

test("a failed second SEARCH page cannot return a partial public dataset", async () => {
  const offsets: number[] = [];
  const deps = largeFilterClient((_path, query, method) => {
    assert.equal(method, "SEARCH");
    offsets.push(query.offset);
    if (query.offset) throw new Error("CMS page unavailable");
    return Array.from({ length: 1000 }, (_, id) => ({ id }));
  });
  const { readPublicItems } = load("server/utils/publicItems.ts", deps);
  await assert.rejects(
    () => readPublicItems("municipality_scores", { filter: { municipality: { _in: teamKeys } } }),
    /CMS page unavailable/,
  );
  assert.deepEqual(offsets, [0, 1000]);
});
