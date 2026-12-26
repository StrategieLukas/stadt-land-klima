import { ORGANISATION_TEAM_KEY } from "../../../src/frontend/shared/organisationTeamKeys.js";
import * as searchDocumentContent from "../../../src/frontend/shared/searchDocumentContent.js";
import { PUBLIC_NUXT_ROUTES } from "../../../src/frontend/shared/publicRoutes.js";
import { staticSearchMessages } from "../../../src/frontend/shared/staticSearchMessages.js";
import { loggingModule } from "./lib/loggingModules.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import ts from "typescript";
const root = new URL("../../../src/frontend/", import.meta.url);
const require = createRequire(new URL("package.json", root));
type Row = Record<string, any>;
const sdk = {
  readItems: (collection: string, query: Row) => ({ collection, query }),
  readUsers: (query: Row) => ({ collection: "directus_users", query }),
};
function load(name: string, dependencies: Row = {}, globals: Row = {}): Row {
  const module = { exports: {} };
  const source = readFileSync(new URL(name, root), "utf8");
  runInNewContext(
    ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
      .outputText,
    {
      module,
      exports: module.exports,
      URL,
      Set,
      console,
      process: { env: {} },
      setInterval: () => 1,
      clearInterval() {},
      require: (id: string) => (id in dependencies ? dependencies[id] : (loggingModule(id) ?? require(id))),
      ...globals,
    },
  );
  return module.exports;
}
const extract = load("server/utils/extractContent.ts", {
  "../../shared/searchDocumentContent.ts": searchDocumentContent,
  "../../shared/staticSearchMessages.ts": { staticSearchMessages },
  "../../shared/publicRoutes.ts": { PUBLIC_NUXT_ROUTES },
});
const parseCms = load("server/utils/parseCms.ts");
const cms = load("server/utils/cmsValue.ts", { "./parseCms": parseCms });
const sources = load("server/utils/searchSources.ts", {
  "../../shared/organisationTeamKeys.ts": { ORGANISATION_TEAM_KEY },
  "@directus/sdk": sdk,
  "./parseCms": parseCms,
  "./extractContent": extract,
  "../../shared/staticSearchMessages.ts": { staticSearchMessages },
});
const wahlcheck = load("server/utils/wahlcheckRoute.ts", {
  "@directus/sdk": sdk,
  "./parseCms": parseCms,
});
const snapshot = load("server/utils/searchSnapshot.ts", {
  "@directus/sdk": sdk,
  "./parseCms": parseCms,
  "./cmsValue": cms,
  "./extractContent": extract,
  "./searchSources": sources,
  "./wahlcheckRoute": wahlcheck,
});
const reconciliation = load("server/utils/searchReconciliation.ts");
const visibility = load("server/utils/searchVisibility.ts", {
  "@directus/sdk": sdk,
  "./cmsValue": cms,
  "./extractContent": extract,
  "./searchSources": sources,
  "./wahlcheckRoute": wahlcheck,
});

test("team search includes translated seed names only while the original label is unchanged", () => {
  const team = { team_key: "finances", label: "Finanzen" };
  const doc = sources.buildSourceDoc("team", team);
  assert.equal(doc.url, "/organisation#team-finances");
  assert.equal(doc.text, "Finanzen Finances Finanze");
  assert.equal(sources.buildSourceDoc("team", { ...team, label: "Fundraising" }).text, "Fundraising");
  assert.equal(sources.buildSourceDoc("team", { ...team, team_key: "bad key" }), null);
});

test("search reconciliation paginates all types without skipping rows while deleting, then waits for every task", async () => {
  const stored = Array.from({ length: 651 }, (_, i) => ({ id: `old_${i}` }));
  const removed: string[] = [];
  const added: Row[] = [];
  const offsets: number[] = [];
  let task = 0;
  let waited = 0;
  const index = {
    getDocuments: async ({ offset, limit }: Row) => {
      offsets.push(offset);
      return { results: stored.slice(offset, offset + limit) };
    },
    deleteDocuments: async (ids: string[]) => {
      removed.push(...ids);
      for (const id of ids)
        stored.splice(
          stored.findIndex((doc) => doc.id === id),
          1,
        );
      return { taskUid: ++task };
    },
    addDocuments: async (docs: Row[]) => {
      added.push(...docs);
      return { taskUid: ++task };
    },
  };
  await reconciliation.reconcileSearchIndex(index, async () => {
    waited++;
    return { status: "succeeded" };
  }, [{ id: "new_public" }]);
  assert.deepEqual(offsets, [0, 200, 400, 600]);
  assert.equal(removed.length, 651);
  assert.equal(new Set(removed).size, 651);
  assert.equal(added.length, 1);
  assert.equal(waited, 5);
});

test("search reconciliation rejects incomplete reads, duplicate identities and failed asynchronous writes", async () => {
  let writes = 0;
  const index = {
    getDocuments: async (): Promise<Row> => {
      throw Error("offline");
    },
    deleteDocuments: async () => {
      writes++;
    },
    addDocuments: async () => {
      writes++;
      return { taskUid: 1 };
    },
  };
  await assert.rejects(
    reconciliation.reconcileSearchIndex(index, async () => ({ status: "succeeded" }), [{ id: "public" }]),
    /offline/,
  );
  assert.equal(writes, 0);
  await assert.rejects(
    reconciliation.reconcileSearchIndex(index, async () => ({ status: "succeeded" }), [{ id: "same" }, { id: "same" }]),
    /Duplicate/,
  );
  assert.equal(writes, 0);
  index.getDocuments = async () => ({ results: [] });
  await assert.rejects(
    reconciliation.reconcileSearchIndex(index, async () => ({ status: "failed" }), [{ id: "public" }]),
    /task failed/,
  );
});

test("the full snapshot refuses orphan page/news blocks and requires publication for blocks and parents", async () => {
  const requests: Row[] = [];
  const client = {
    request: async (request: Row) => {
      requests.push(request);
      if (request.collection === "pages")
        return [{ id: "page", slug: "public", name: "Public", contents: "body", status: "published" }];
      if (request.collection === "news_items")
        return [{ id: "news", slug: "news-public", title: "News", status: "published" }];
      if (request.collection === "blocks")
        return [
          {
            uuid: request.query.filter.entity_type._eq,
            entity_uuid: request.query.filter.entity_type._eq === "pages" ? "page" : "news",
            bundle: "text",
            props: { text: "visible" },
          },
          { uuid: "orphan", entity_uuid: "unpublished-parent", bundle: "text", props: { text: "PRIVATE" } },
        ];
      return [];
    },
  };
  const { docs } = await snapshot.collectSearchSnapshot(client);
  assert.ok(!JSON.stringify(docs).includes("PRIVATE"));
  for (const request of requests.filter((row) => ["blocks", "pages"].includes(row.collection)))
    assert.equal(request.query.filter.status._eq, "published");
  const failure = {
    request: async (request: Row) => {
      if (request.collection === "directus_users") throw Error("members unavailable");
      return client.request(request);
    },
  };
  await assert.rejects(snapshot.collectSearchSnapshot(failure), /members unavailable/);
});

test("search startup stays closed on failed reconciliation and becomes ready only after completed tasks", async () => {
  let fail = true;
  let now = 0;
  let retry = () => {};
  let plugin: () => Promise<void> = async () => {};
  const state = { ready: false };
  const index = { updateSettings: async () => ({ taskUid: 1 }) };
  load(
    "server/plugins/reindex.ts",
    {
      "../utils/searchSnapshot": {
        createSearchCms: () => ({}),
        collectSearchSnapshot: async () => {
          if (fail) throw Error("partial");
          return { docs: [], counts: {} };
        },
      },
      "../utils/searchReconciliation": { searchReadiness: state, reconcileSearchIndex: async () => {} },
    },
    {
      Date: { now: () => now },
      setInterval: (callback: () => void, interval: number) => {
        assert.ok(interval <= 30_000);
        retry = callback;
        return 1;
      },
      defineNitroPlugin: (fn: () => Promise<void>) => {
        plugin = fn;
      },
      useRuntimeConfig: () => ({ public: { appEnv: "production" }, directusFrontendServerToken: "private" }),
      getMeilisearch: () => ({ index: () => index, tasks: { waitForTask: async () => ({ status: "succeeded" }) } }),
    },
  );
  await plugin();
  assert.equal(state.ready, false);
  fail = false;
  now = 30_000;
  retry();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(state.ready, true);
});

test("public search checks live publication and rejects stale slugs, private members and legacy identities", async () => {
  const hits = [
    { id: "page_live", type: "page", url: "/live" },
    { id: "page_draft", type: "page", url: "/draft" },
    { id: "event_old", type: "event", url: "/events/old" },
    { id: "member_private", type: "member", url: "/organisation#member-private" },
    { id: "static_feedback", type: "static_page", url: "/obsolete-contact" },
  ];
  const client = {
    request: async ({ collection, query }: Row) => {
      if (collection === "pages") {
        assert.equal(query.filter.status._eq, "published");
        return [
          { slug: "live", status: "published" },
          { slug: "draft", status: "draft" },
        ];
      }
      if (collection === "directus_users") {
        assert.equal(query.filter.show_on_team_page._eq, true);
        return [];
      }
      return [];
    },
  };
  const visible = await visibility.publicSearchHits(client, hits);
  assert.deepEqual(
    Array.from(visible, (hit: Row) => hit.id),
    ["page_live"],
  );
  await assert.rejects(
    visibility.publicSearchHits(
      {
        request: async () => {
          throw Error("offline");
        },
      },
      hits,
    ),
    /offline/,
  );
});

test("public block search requires a live published parent and its current URL", async () => {
  const parent = "11111111-1111-4111-8111-111111111111";
  const client = {
    request: async ({ collection }: Row) =>
      collection === "blocks"
        ? [{ uuid: "block", entity_type: "pages", entity_uuid: parent, status: "published" }]
        : [{ id: parent, slug: "current", status: "published" }],
  };
  const hits = [
    { id: "block_block", type: "block", url: "/old#block-block" },
    { id: "block_block", type: "block", url: "/current#block-block" },
  ];
  const visible = await visibility.publicSearchHits(client, hits);
  assert.equal(visible.length, 1);
  assert.equal(visible[0].url, "/current#block-block");
});

test("page and measure extractors refuse draft, archived and missing publication state", () => {
  for (const status of ["draft", "archived", undefined, null]) {
    assert.equal(extract.buildPageDoc({ slug: "hidden", contents: "Private", status }), null);
    assert.equal(extract.buildMeasureDoc({ slug: "hidden", name: "Private", status }), null);
  }
  assert.ok(extract.buildPageDoc({ slug: "live", contents: "Public", status: "published" }));
  assert.ok(extract.buildMeasureDoc({ slug: "live", name: "Public", status: "published" }));
});

test("job search snapshots index published descriptions without contact or application fields", async () => {
  const role = {
    slug: "climate-planner",
    role_title: "Climate planner",
    status: "published",
    tasks: "**Plan** [mobility](https://example.invalid/tasks)",
    qualifications: "Experience with data",
    benefits: "Remote work",
    organisation: { name: "Climate Office" },
    contact_notes: "Contact details",
    application_url: "https://example.invalid/apply",
  };
  const { docs, counts } = await snapshot.collectSearchSnapshot({
    request: async ({ collection, query }: Row) => {
      if (collection !== "job_offers") return [];
      assert.equal(query.filter.status._eq, "published");
      assert.deepEqual(
        new Set(query.fields),
        new Set(["slug", "role_title", "status", "tasks", "qualifications", "benefits", "organisation.name"]),
      );
      return [
        role,
        { ...role, slug: "draft", status: "draft" },
        { ...role, slug: "withdrawn", status: "archived" },
        { ...role, slug: "unknown", status: undefined },
        { ...role, slug: "invalid/slug" },
        { ...role, slug: "no-title", role_title: "" },
      ];
    },
  });
  assert.equal(counts.job_offers, 1);
  assert.deepEqual(structuredClone(docs.filter((doc: Row) => doc.type === "job")), [
    {
      id: "job_climate-planner",
      type: "job",
      title: "Climate planner",
      text: "Climate Office Plan mobility Experience with data Remote work",
      url: "/jobs/climate-planner",
      meta: "Climate Office",
    },
  ]);
});

test("cached job results require the same published slug and detail route on each search", async () => {
  let published = true;
  const job = { id: "job_planner", type: "job", url: "/jobs/planner" };
  const hits = [
    { ...job, url: "/jobs/former-slug" },
    { ...job, url: "/news/planner" },
    { ...job, id: "job_removed", url: "/jobs/removed" },
    job,
  ];
  const client = {
    request: async ({ collection, query }: Row) => {
      assert.equal(collection, "job_offers");
      assert.equal(query.filter.status._eq, "published");
      assert.deepEqual(new Set(query.filter.slug._in), new Set(["planner", "removed"]));
      assert.deepEqual(new Set(query.fields), new Set(["slug", "status"]));
      return [{ slug: "planner", status: published ? "published" : "draft" }];
    },
  };
  assert.deepEqual(await visibility.publicSearchHits(client, hits), [job]);
  published = false;
  assert.deepEqual(await visibility.publicSearchHits(client, hits), []);
});

test("static search includes all job listings and localized copy for each canonical route", async () => {
  const pages = extract.buildStaticPageDocs();
  assert.deepEqual(
    new Set(pages.filter((doc: Row) => doc.id.startsWith("static_jobs")).map((doc: Row) => doc.url)),
    new Set(["/jobs", "/job-market", "/werkstudis", "/praktikum", "/ehrenamt"]),
  );
  for (const { id, url, titleKey, textKeys } of PUBLIC_NUXT_ROUTES) {
    const page = pages.find((doc: Row) => doc.id === id);
    assert.ok(page, `Missing search document for ${url}`);
    assert.equal(page.url, url);
    for (const [locale, messages] of Object.entries(staticSearchMessages)) {
      for (const key of [titleKey, ...textKeys]) {
        assert.ok(messages[key] && page.text.includes(messages[key]), `${url} omits ${locale} text for ${key}`);
      }
    }
  }
  const visible = await visibility.publicSearchHits({ request: async () => [] }, [
    ...pages,
    { id: "static_jobs", type: "static_page", url: "/praktikum" },
    { id: "static_jobs_internship", type: "static_page", url: "/obsolete-listing" },
  ]);
  assert.deepEqual(visible, [...pages]);
});

test("tour search drops withdrawn reports, renamed stops and stops with unpublished parents", async () => {
  const stop = {
    id: "station",
    slug: "west",
    status: "published",
    title: "West station",
    tour: { slug: "summer", title: "Summer tour", status: "published" },
    report_status: "published",
    report_title: "Community visit",
    teaser: "Report excerpt",
  };
  const client = {
    request: async ({ collection, query }: Row) => {
      assert.equal(collection, "success_project_tour_stops");
      assert.equal(query.filter.status._eq, "published");
      assert.equal(query.filter.tour.status._eq, "published");
      assert.deepEqual([...query.filter.id._in], [stop.id]);
      return stop.tour.status === "published" ? [stop] : [];
    },
  };
  const report = sources.buildSourceDoc("tour_stop", stop);
  assert.equal(report.url, "/projects/tours/summer/west");
  assert.equal(report.title, stop.report_title);
  assert.ok(report.text.includes(stop.teaser));
  assert.equal(report.requiresPublishedReport, true);
  assert.deepEqual(await visibility.publicSearchHits(client, [report]), [report]);

  stop.report_status = "draft";
  assert.deepEqual(await visibility.publicSearchHits(client, [report]), []);
  const visit = sources.buildSourceDoc("tour_stop", stop);
  assert.equal(visit.title, stop.title);
  assert.doesNotMatch(JSON.stringify(visit), /Community visit|Report excerpt/);
  assert.equal(visit.requiresPublishedReport, false);
  assert.deepEqual(await visibility.publicSearchHits(client, [visit]), [visit]);
  const legacy = { ...visit, requiresPublishedReport: undefined };
  assert.deepEqual(await visibility.publicSearchHits(client, [legacy]), []);
  stop.slug = "east";
  assert.deepEqual(await visibility.publicSearchHits(client, [visit]), []);
  stop.tour.status = "draft";
  assert.deepEqual(await visibility.publicSearchHits(client, [{ ...visit, url: "/projects/tours/summer/east" }]), []);
});

test("Wahlcheck search deduplicates municipalities and requires answers on the latest public election", async () => {
  const municipality = { name: "Teststadt", slug: "stadt", localteam_id: { id: "team", name: "Team" } };
  const election = { id: "first", is_public: true, is_party_election: false, descriptor: "Wahl" };
  let answered = true;
  let candidateReads = 0;
  const client = {
    request: async ({ collection, query }: Row) => {
      if (collection === "municipalities") {
        assert.equal(query.filter.slug._eq, municipality.slug);
        return [municipality];
      }
      if (collection === "elections") {
        assert.equal(query.filter.is_public._eq, true);
        if (!query.filter.localteam) {
          const area = { slug: municipality.slug };
          return [{ localteam: { municipality_id: [area] } }, { localteam: { municipality_id: area } }];
        }
        assert.equal(query.filter.localteam._eq, municipality.localteam_id.id);
        assert.deepEqual([...query.sort], ["-date_created", "-id"]);
        assert.equal(query.limit, 1);
        return election.is_public ? [election] : [];
      }
      assert.equal(collection, "candidate");
      assert.equal(query.filter.election._eq, election.id);
      assert.equal(query.filter.has_answered._eq, true);
      assert.deepEqual([...query.fields], ["id"]);
      assert.equal(query.limit, 1);
      candidateReads++;
      return answered ? [{ id: "candidate-marker" }] : [];
    },
  };
  const selections = await wahlcheck.collectSearchElections(client);
  assert.equal(selections.length, 1);
  assert.equal(candidateReads, 1);
  const cached = sources.buildElectionDoc(selections[0]);
  assert.equal(cached.url, "/elections/wahlcheck/stadt");
  assert.doesNotMatch(JSON.stringify(cached), /candidate-marker/);
  assert.deepEqual(await visibility.publicSearchHits(client, [cached]), [cached]);

  // A new public election owns the same URL immediately, even before anyone has answered.
  election.id = "second";
  answered = false;
  assert.equal((await wahlcheck.collectSearchElections(client)).length, 0);
  assert.deepEqual(await visibility.publicSearchHits(client, [cached]), []);
  answered = true;
  const replacement = sources.buildElectionDoc((await wahlcheck.collectSearchElections(client))[0]);
  assert.equal(replacement.id, "election_second");
  assert.deepEqual(await visibility.publicSearchHits(client, [cached, replacement]), [replacement]);
  election.is_public = false;
  assert.deepEqual(await visibility.publicSearchHits(client, [replacement]), []);
});

test("measure search checks live publication even when an old document still exists", async () => {
  const hits = ["live", "draft"].map((slug) => ({ id: `measure_${slug}`, type: "measure", url: `/measures/${slug}` }));
  const visible = await visibility.publicSearchHits(
    {
      request: async ({ collection, query }: Row) => {
        assert.equal(collection, "measures");
        assert.equal(query.filter.status._eq, "published");
        assert.equal(query.filter.catalog_version.hidden._eq, false);
        assert.equal(query.filter.catalog_version.isCurrentFrontend._eq, true);
        assert.ok(query.fields.includes("status"));
        return [
          { slug: "live", status: "published" },
          { slug: "draft", status: "draft" },
        ];
      },
    },
    hits,
  );
  assert.deepEqual(
    Array.from(visible, (hit: Row) => hit.id),
    ["measure_live"],
  );
});

test("snapshot measures explicitly request publication state and exclude nonpublished records", async () => {
  const { docs } = await snapshot.collectSearchSnapshot({
    request: async ({ collection, query }: Row) => {
      if (collection === "measure_catalog") return [{ id: "catalog", name: "Current" }];
      if (collection === "measures") {
        assert.equal(query.filter.status._eq, "published");
        assert.ok(query.fields.includes("status"));
        return [
          { slug: "live", status: "published" },
          { slug: "draft", status: "draft" },
        ];
      }
      return [];
    },
  });
  assert.ok(docs.some((doc: Row) => doc.id === "measure_live"));
  assert.ok(!docs.some((doc: Row) => doc.id === "measure_draft"));
});

test("CMS page search uses the selected source, safe nested IDs and canonical URLs", () => {
  const page = {
    slug: "campaign/summer",
    name: "Summer",
    status: "published",
    contents: "Old HTML",
    markdown: "**New** text",
    content_source: "markdown",
  };
  const doc = extract.buildPageDoc(page);
  assert.equal(doc.id, "page_campaign__summer");
  assert.equal(doc.url, "/campaign/summer");
  assert.equal(doc.text, "New text");
  assert.equal(extract.buildPageDoc({ ...page, content_source: "blokkli" }), null);
  assert.equal(extract.buildPageDoc({ ...page, slug: "map", render_mode: "standard" }), null);
  assert.equal(extract.buildPageDoc({ ...page, slug: "map", render_mode: "append" }).url, "/map");
  assert.equal(extract.buildPageDoc({ ...page, slug: "elections/thesen/private" }), null);
  assert.match(searchDocumentContent.extractBlockText("donation_page", {}), /Spenden/);
});

test("static search hits follow active replacements and recover on empty content", async () => {
  const hit = { type: "static_page", id: "static_map", url: "/map" };
  let markdown = "Replacement";
  const client = { request: async () => [{ id: "uuid", slug: "map", content_source: "markdown", markdown }] };
  assert.equal((await visibility.publicSearchHits(client, [hit])).length, 0);
  markdown = " ";
  assert.equal((await visibility.publicSearchHits(client, [hit])).length, 1);
});
