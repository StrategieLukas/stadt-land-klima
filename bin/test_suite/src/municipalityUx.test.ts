import {
  choicesFor,
  evaluate,
  parseNumberInput,
  trees,
  treeFor,
  type Answers,
} from "../../../src/directus/extensions/custom-slk-interfaces/src/measure-infos/decisionTree.ts";
import {
  assessment,
  draftWriter,
  readDraft,
  type Draft,
} from "../../../src/directus/extensions/custom-slk-interfaces/src/measure-infos/assessmentDraft.ts";
import { categoryComparison } from "../../../src/directus/extensions/endpoint-pdf-service/src/comparison.ts";
import { directusUrl } from "../../../src/directus/extensions/custom-slk-interfaces/src/directus-url.ts";
import { isUnrated } from "../../../src/frontend/shared/ratingIcons.js";
import assert from "node:assert/strict";
import { participationCounts } from "../../../src/frontend/server/utils/municipalityParticipation.ts";
import {
  ProjectSignals,
  recommendProjects,
  isProjectDestination,
} from "../../../src/frontend/server/utils/projectRecommendations.ts";
import { test } from "node:test";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import {
  reportFilename,
  inlinePdfDisposition,
} from "../../../src/directus/extensions/endpoint-pdf-service/src/filename.ts";
import { municipalityRanks } from "../../../src/directus/extensions/hook-calc-score-and-ranks/src/ranks.ts";
import {
  historyFingerprint,
  markAssessmentEdit,
  recordRatingHistory,
} from "../../../src/directus/extensions/hook-calc-score-and-ranks/src/history.ts";
import { fileURLToPath } from "node:url";
import { socialSvg } from "../../../src/frontend/server/utils/socialArtwork.ts";
import { previewPercent } from "../../../src/frontend/shared/socialPreview.ts";
import { sectorPreviewSvg } from "../../../src/frontend/server/utils/sectorPreview.ts";
import type { MapAssessment } from "../../../src/frontend/shared/contracts/map.js";
import { municipalityMarkers } from "../../../src/frontend/shared/municipalityMap.js";
import { createMapProgressFormatter } from "../../../src/frontend/shared/leafletMarker.js";

const frontend = createRequire(new URL("../../../src/frontend/package.json", import.meta.url));

const facts = { state: "Hessen", population: 12_000 };

test("the v1.0 catalogue produces the expected colour for each written level", () => {
  // One representative sequence of answers per level in the measure's
  // palette, from red to dark green. Automatic facts consume no user input.
  const routes: Record<string, (string | Answers)[]> = {
    EN_02: ["NN", "YNN", "YNY", "YYN", "YYY"],
    EN_03: ["NNN", "NNY", "NYY", "Y"],
    EN_05: ["NN", "NY", "YYN", "YYY"],
    EN_06: ["YY", "YNNN", "YNNY", "N"],
    EN_07: ["N", { monitor: true, share: 33 }, { monitor: true, share: 70 }, { monitor: true, share: 100 }],
    EN_09: [{ membership: "gas" }, { membership: "both" }, { membership: "renewables" }],
    EN_10: ["N", "YN", "YYN", "YYY"],
    EN_11: ["NNN", "YYNY", "NYN", "NYYN", "YYYYY"],
    EN_13: ["NN", "NY", "YN", "YYN", "YYY"],
    GW_02: ["YN", "YYYN", "YYYYYN", "YYYYYYN", "YYYYYYY"],
    GW_03: ["NN", "YYNNNNN", "YYYNNNN", "YYYYYNN", "YYYYYYN"],
    GW_04: ["N", "YYN", "YYYYN", "YYYYY"],
    GW_05: ["NNY", "NY", "YYN", "YYYYYN", "YYYYYY"],
    IWK_03: ["NNNNNNN", "NNNNNNY", "NNNY", "NNY", "Y"],
    IWK_05: ["N", "YYN", "YYYYYYN", "YYYYYYY"],
    IWK_08: ["NYNNNN", "NYYNNN", "NYYYNN", "NYYYYN", "Y"],
    IWK_10: ["N", "YN", "YYNNY", "YYNY"],
    IWK_11: ["NN", "YN", "YYNNNNNNN", "YYYYYYNNN", "YYYYYYYYY"],
    KV_02: ["N", "YNNN", "YYNN", "YYYN", "YYYY"],
    KV_03: ["N", "YN", "YYNY", "YYYY"],
    KV_07: ["NN", "NY", "YYN", "YYY"],
    KV_08: ["NNN", "NNY", "NY", "Y"],
    KV_09: ["N", "YYN", "YYYN", "YYYYY"],
    KV_10: ["N", "YYN", "YYYYYN", "YYYYYY"],
    KV_11: ["NNNN", "NNNY", "NNY", "NY", "Y"],
    LNE_02: ["NNN", "YNN", "YYN", "YYY"],
    LNE_05: ["N", "YN", "YYN", "YYYYN", "YYYYY"],
    LNE_08: ["NN", "NY", "YYYNNNN", "YYYYNNN", "YYYYYYN"],
    VK_03: ["NNY", "NY", "YNY", "YYYY"],
    VK_04: ["N", "YN", "YYYN", "YYYY"],
    VK_06: ["NN", "NY", "YYYNNN", "YYYYNN", "YYYYYN"],
    VK_08: ["NNN", "NYN", "NYYY", "Y"],
    VK_20: ["NNN", "NY", "YN", "YY"],
  };
  assert.deepEqual(trees.map((t) => t.measure).sort(), Object.keys(routes).sort());
  for (const manual of ["EN_01", "VK_01", "VK_05", "VK_16"]) assert.equal(treeFor(manual, "v1.0"), undefined);
  for (const [code, examples] of Object.entries(routes)) {
    assert.equal(treeFor(code, "beta"), undefined);
    const tree = treeFor(code, "v1.0")!;
    const expected = choicesFor(examples.length === 5 ? "4" : examples.length === 4 ? "7" : "6");
    for (const [index, example] of examples.entries()) {
      const answers: Answers = typeof example === "string" ? {} : example;
      for (const yn of typeof example === "string" ? example : "") {
        const { visiblePath, rating, review, exclusion } = evaluate(tree, answers, facts);
        assert.ok(!rating && !review && !exclusion, code + " " + example);
        const step = visiblePath.at(-1)!;
        assert.ok(!step.fact && !Object.hasOwn(answers, step.id));
        answers[step.id] = yn === "Y";
      }
      assert.equal(evaluate(tree, answers, facts).rating, expected[index], code + " " + example);
    }
  }
});

test("every branch terminates, uses translated labels and only keeps reachable responses", () => {
  const keys = new Set<string>();
  for (const tree of trees) {
    const reached = new Set<string>();
    const visit = (answers: Answers, state: string | null, population: number | null) => {
      const result = evaluate(tree, answers, { state, population });
      assert.deepEqual(result.answers, answers);
      // Display rules may suppress context, never a question the editor must answer.
      assert.deepEqual(
        result.visiblePath.filter((step) => !step.fact),
        result.path.filter((step) => !step.fact),
      );
      for (const step of result.path) {
        keys.add(step.label);
        reached.add(step.id);
        if (step.fact) assert.equal(result.answers[step.id], undefined);
      }
      if (result.review) keys.add(result.review);
      if (result.exclusion) {
        keys.add(result.exclusion.reason);
        if (result.exclusion.law) keys.add(result.exclusion.law);
      }
      if (result.rating || result.review || result.exclusion) return;
      const last = result.path.at(-1)!;
      assert.ok(!last.fact && !Object.hasOwn(answers, last.id));
      let choices: Answers[string][] = [true, false];
      if ("options" in last) {
        choices = last.options.map(({ value, label }) => {
          keys.add(label);
          assert.ok(value.trim());
          return value;
        });
        assert.ok(choices.length >= 2 && new Set(choices).size === choices.length);
      } else if ("number" in last) {
        const { min, max, bands = [] } = last.number;
        const thresholds = bands.map((band) => band.min);
        assert.ok(thresholds.every((n, i) => !i || n < thresholds[i - 1]));
        choices = [min ?? (thresholds.at(-1) ?? max ?? 0) - 1, ...thresholds];
        if (max !== undefined) choices.push(max);
      }
      for (const choice of choices) visit({ ...answers, [last.id]: choice }, state, population);
    };
    visit({}, "Hessen", 12_000);
    if (Object.values(tree.questions).some((q) => q.fact)) {
      visit({}, "Bayern", 123_456);
      visit({}, null, null);
      for (const population of [20_000, 50_000]) visit({}, "Berlin", population);
    }
    assert.deepEqual([...reached].sort(), Object.keys(tree.questions).sort(), tree.measure);
  }
  for (const lang of ["de-DE", "en-GB", "it-IT"])
    for (const key of keys) {
      const file = new URL(`../../../src/directus/translations/${lang}/${key}.${lang}.yaml`, import.meta.url);
      const row = frontend("yaml").parse(readFileSync(file, "utf8"));
      assert.equal(row.key, key);
      assert.ok(row.value.trim());
    }
});

test("membership categories route by stable value and reject other answer types", () => {
  const tree = treeFor("EN_09", "v1.0")!;
  assert.equal(evaluate(tree, { membership: "neither" }, facts).rating, "0.25");
  for (const membership of ["", "other", "criteria.en_09.both", "constructor", true, 0]) {
    const result = evaluate(tree, { membership }, facts);
    assert.deepEqual(result.answers, {});
    assert.equal(result.rating, null);
  }
});

test("numeric answers accept local decimals, enforce inclusive bounds and keep review distinct from missing", () => {
  assert.equal(parseNumberInput(" 69,95 "), 69.95);
  assert.equal(parseNumberInput("-0.5"), -0.5);
  assert.equal(parseNumberInput("0"), 0);
  for (const text of ["", " ", "-", "3,", "3..5", "1,2.3", "1e2", "0x10", "NaN", "Infinity", "35%"])
    assert.equal(parseNumberInput(text), undefined);
  const tree = treeFor("EN_07", "v1.0")!;
  const run = (share: Answers[string]) => evaluate(tree, { monitor: true, share }, facts);
  for (const share of [0, 32.99]) {
    assert.equal(run(share).allowManual, true);
    assert.deepEqual(run(share).answers, { monitor: true, share });
  }
  assert.equal(run(69.99).rating, "0.25");
  assert.equal(run(99.99).rating, "0.75");
  for (const share of [-0.01, 100.01, NaN, Infinity, -Infinity, true, "70", ""]) {
    const result = run(share);
    assert.deepEqual(result.answers, { monitor: true });
    assert.equal(result.rating, null);
    assert.equal(result.review, null);
    assert.equal(result.path.at(-1)?.id, "share");
  }
  assert.deepEqual(evaluate(tree, { monitor: false, share: 100 }, facts).answers, { monitor: false });
});

test("numeric questions support open bounds and further questions without contributing to the score", () => {
  const tree = structuredClone(treeFor("EN_07", "v1.0")!);
  const share = tree.questions.share;
  assert.ok("number" in share);
  const run = (value: number) => evaluate(tree, { monitor: true, share: value }, facts);
  delete share.number.min;
  assert.equal(run(-5).allowManual, true);
  assert.equal(run(101).rating, null);
  delete share.number.max;
  share.number.otherwise = "more";
  tree.questions.more = { label: "more", yes: "green", no: "red", points: 2 };
  assert.equal(run(-5).path.at(-1)?.id, "more");
  assert.equal(run(500).rating, "1");
  share.number.min = 0;
  assert.equal(run(-5).path.at(-1)?.id, "share");
  const result = evaluate(tree, { monitor: true, share: 5, more: true }, facts);
  assert.equal(result.points, 2);
  assert.deepEqual(evaluate(tree, { ...result.answers, share: 80 }, facts).answers, { monitor: true, share: 80 });
});

test("automated steps check municipal facts, abstain on ambiguous cutoffs and ignore forged answers", () => {
  const offices = treeFor("KV_08", "v1.0")!;
  const next = (population: number | null) =>
    evaluate(offices, { senior: false, size: true }, { state: null, population });
  assert.equal(next(19_999).path.at(-1)?.id, "small");
  assert.equal(next(20_001).path.at(-1)?.id, "large");
  assert.equal(next(20_000).review, "measure_rating.dialogue.review_gap");
  assert.equal(next(null).path.at(-1)?.id, "check");
  assert.equal(next(0).path.at(-1)?.id, "check");
  const repair = treeFor("IWK_10", "v1.0")!;
  const answers = { promoted: true, supported: true, joint: false };
  for (const [population, id] of [
    [49_999, "small"],
    [50_001, "large"],
  ] as const) {
    const result = evaluate(repair, answers, { state: null, population });
    assert.equal(result.path.at(-1)?.id, id);
    assert.equal(result.path.at(-2)?.automatic, population);
  }
  assert.equal(evaluate(repair, answers, { state: null, population: 50_000 }).allowManual, true);
  assert.equal(evaluate(repair, { ...answers, joint: true }, facts).path.at(-1)?.id, "shared");
  const heating = treeFor("GW_02", "v1.0")!;
  assert.equal(evaluate(heating, { network: false }, facts).exclusion?.reason, "criteria.gw_02.reason");
  assert.equal(evaluate(heating, { network: true, plan: false }, facts).rating, "0");
});

test("rating dialogue scopes the tree by catalogue and measure, and prefills Bavaria only there", () => {
  const tree = treeFor("IWK_11", "v1.0");
  assert.ok(tree);
  assert.equal(treeFor("IWK_11", "v2.0"), undefined);
  const bavaria = evaluate(tree, { jurisdiction: false, adopted: true }, { state: "Bayern" });
  assert.equal(bavaria.exclusion?.reason, "packaging_tax.bavaria");
  assert.deepEqual(bavaria.answers, {});
  assert.equal(bavaria.path.length, 1);
  assert.equal(bavaria.path[0].automatic, "Bayern");
  for (const state of [null, "", "BY", "Unknown"])
    assert.equal(evaluate(tree, {}, { state }).review, "packaging_tax.unknown");
  assert.equal(evaluate(tree, {}, facts).rating, null);
  assert.equal(evaluate(tree, { adopted: false, planned: false }, facts).rating, "0");
  assert.equal(evaluate(tree, { adopted: false, planned: true }, facts).review, "packaging_tax.review");
  assert.equal(evaluate(tree, { adopted: true, active: false }, facts).rating, "0.25");
  const changed = evaluate(tree, { adopted: false, active: true, revenue: true }, facts);
  assert.deepEqual(changed.answers, { adopted: false });
  assert.deepEqual(
    changed.path.map((step) => step.id),
    ["jurisdiction", "adopted", "planned"],
  );
  assert.equal(changed.rating, null);
});

test("population rules show only the applicable guidance or a single manual fallback", () => {
  for (const [code, cutoff, prefix, fallback] of [
    ["KV_08", 20_000, { senior: false }, "check"],
    ["IWK_10", 50_000, { promoted: true, supported: true, joint: false }, "shared"],
  ] as const) {
    const tree = treeFor(code, "v1.0")!;
    const run = (population: number | null) => evaluate(tree, prefix, { state: "Hessen", population });
    for (const population of [null, 0, -1, 1.5]) {
      const result = run(population);
      assert.equal(result.visiblePath.at(-1)?.id, fallback);
      assert.ok(!result.visiblePath.some((step) => step.fact));
      assert.equal(result.path.at(-2)?.id, "size");
      assert.deepEqual(result.answers, prefix);
    }
    for (const [count, branch] of [
      [cutoff - 1, "small"],
      [cutoff, "boundary"],
      [cutoff + 1, "large"],
    ] as const) {
      const result = run(count);
      const automatic = result.visiblePath.filter((step) => step.fact);
      assert.equal(automatic.length, 1);
      assert.equal(automatic[0].label, "criteria." + code.toLowerCase() + ".population_" + branch);
      assert.equal(automatic[0].automatic, count);
      if (branch === "boundary") assert.ok(result.allowManual && result.review);
      else assert.equal(result.visiblePath.at(-1)?.id, branch);
    }
  }
  const joint = evaluate(
    treeFor("IWK_10", "v1.0")!,
    { promoted: true, supported: true, joint: true, small: true },
    facts,
  );
  assert.deepEqual(
    joint.visiblePath.map((step) => step.id),
    ["promoted", "supported", "joint", "shared"],
  );
  assert.ok(!Object.hasOwn(joint.answers, "small"));
  const senior = evaluate(treeFor("KV_08", "v1.0")!, { senior: true }, facts);
  assert.equal(senior.visiblePath.length, 1);
  assert.equal(senior.rating, "1");
});

test("conditional visibility keeps hidden checks in the draft and numbers only the displayed questions", () => {
  const tree = treeFor("IWK_11", "v1.0")!;
  const bavaria = evaluate(tree, {}, { state: "Bayern" });
  assert.deepEqual(
    bavaria.visiblePath.map((step) => step.id),
    ["jurisdiction"],
  );

  const outside = evaluate(tree, { adopted: true, active: false }, { state: "Baden-Württemberg" });
  assert.deepEqual(
    outside.path.map((step) => step.id),
    ["jurisdiction", "adopted", "active"],
  );
  assert.deepEqual(
    outside.visiblePath.map((step) => step.id),
    ["adopted", "active"],
  );
  assert.equal(outside.rating, "0.25");
  const missing = evaluate(tree, {}, { state: null });
  assert.deepEqual(missing.visiblePath, []);
  assert.equal(missing.review, "packaging_tax.unknown");

  const offices = structuredClone(treeFor("KV_08", "v1.0")!);
  const size = offices.questions.size;
  assert.ok(size.fact === "population");
  const run = (population: number | null) => evaluate(offices, { senior: false }, { state: null, population });
  delete size.visibleWhen;
  for (const population of [10_000, 20_000, 30_000, null]) {
    const result = run(population);
    assert.deepEqual(result.visiblePath, result.path);
  }
  size.visibleWhen = "no";
  assert.deepEqual(
    run(30_000).visiblePath.map((step) => step.id),
    ["senior", "size", "large"],
  );
  assert.deepEqual(
    run(10_000).visiblePath.map((step) => step.id),
    ["senior", "small"],
  );
  assert.deepEqual(
    run(null).visiblePath.map((step) => step.id),
    ["senior", "check"],
  );
  assert.deepEqual(
    run(20_000).visiblePath.map((step) => step.id),
    ["senior"],
  );
});

test("packaging tax waits for the next answer and scores all 128 complete v1.0 combinations", () => {
  const tree = treeFor("IWK_11", "v1.0")!;
  const weights = { revenue: 3, materials: 2, events: 2, support: 2, drinks: 2, food: 2, cutlery: 1 };
  for (let mask = 0; mask < 128; mask++) {
    const answers: Answers = { adopted: true, active: true };
    let points = 0;
    for (const [index, [id, weight]] of Object.entries(weights).entries()) {
      const pending = evaluate(tree, answers, facts);
      assert.equal(pending.rating, null);
      assert.equal(pending.path.at(-1)?.id, id);
      answers[id] = !!(mask & (1 << index));
      if (answers[id]) points += weight;
    }
    const result = evaluate(tree, answers, facts);
    assert.deepEqual(result.answers, answers);
    assert.equal(result.points, points);
    assert.equal(result.rating, points <= 7 ? "0.5" : points <= 11 ? "0.75" : "1");
  }
});

test("unconfigured measures retain their exact Directus colour choices", () => {
  const file = new URL("../../../src/directus/schema/fields/ratings_measures/rating.yaml", import.meta.url);
  const conditions = frontend("yaml").parse(readFileSync(file, "utf8")).meta.conditions;
  let checked = 0;
  for (const condition of conditions) {
    const choices = condition.options.choices as { value: string | null }[] | undefined;
    if (!choices) continue;
    const id = condition.rule._and[0].choices._eq;
    assert.deepEqual(
      choicesFor(id),
      choices.map((choice) => choice.value).filter((value) => value !== null),
    );
    checked++;
  }
  assert.equal(checked, 8);
  assert.deepEqual(choicesFor("unknown"), []);
});

const scope = {
  record: "record",
  measure: "measure",
  tree: "IWK_11",
  catalogue: "v1.0",
  treeVersion: 1,
  state: "Hessen",
  choices: "4",
};
test("rating drafts are bound to their record, configuration and saved assessment", () => {
  const base = assessment({});
  const fields = assessment({ rating: "0.75", source: "text", current_progress: "progress", internal_note: "note" });
  const draft: Draft = {
    version: 1,
    scope,
    base,
    fields,
    answers: { adopted: true },
    path: ["adopted", "active"],
  };
  assert.deepEqual(readDraft(draft, scope, base), draft);
  assert.deepEqual(readDraft(draft, scope, fields), draft);
  assert.equal(readDraft(draft, { ...scope, record: "different" }, base), null);
  assert.equal(readDraft({ ...draft, scope: { ...scope, choices: "0" } }, { ...scope, choices: "0" }, base), null);
  assert.equal(readDraft(draft, { ...scope, state: "Bayern" }, base), null);
  assert.equal(readDraft(draft, { ...scope, treeVersion: 2 }, base), null);
  assert.equal(readDraft(draft, scope, assessment({ rating: "1" })), null);
  assert.equal(readDraft({ ...draft, answers: { adopted: "true" } }, scope, base), null);
  assert.equal(readDraft({ ...draft, version: 2 }, scope, base), null);
  const legacy = {
    ...draft,
    scope: { ...scope, tree: null, catalogue: null, treeVersion: null },
    path: [],
    answers: {},
  };
  const upgraded = readDraft(legacy, scope, base);
  assert.deepEqual(upgraded?.fields, fields);
  assert.deepEqual(upgraded?.answers, {});
  assert.equal(readDraft(legacy, { ...scope, measure: "other" }, base), null);
  assert.equal(readDraft(draft, { ...scope, population: 30_000 }, base), null);
});

test("drafts round-trip numeric and category answers only when valid for the active tree", () => {
  const base = assessment({});
  for (const [tree, answers, invalid] of [
    ["EN_07", { monitor: true, share: 0 }, { monitor: true, share: 101 }],
    ["EN_07", { monitor: true, share: 70.5 }, { monitor: true, share: "70.5" }],
    ["EN_09", { membership: "neither" }, { membership: "unknown" }],
  ] as const) {
    const currentScope = { ...scope, tree, treeVersion: 2 };
    const draft: Draft = { version: 1, scope: currentScope, base, fields: base, answers, path: Object.keys(answers) };
    assert.deepEqual(readDraft(JSON.parse(JSON.stringify(draft)), currentScope, base), draft);
    assert.equal(readDraft({ ...draft, answers: invalid }, currentScope, base), null);
    assert.equal(readDraft({ ...draft, answers: { ...answers, other: true } }, currentScope, base), null);
    assert.equal(readDraft({ ...draft, scope: { ...currentScope, treeVersion: 1 } }, currentScope, base), null);
  }
});

test("rating draft autosave serializes queued changes, keeps the newest text and retries failures", async () => {
  const base = assessment({});
  const draft: Draft = { version: 1, scope, base, fields: base, answers: {}, path: [] };
  const calls: string[] = [];
  const states: string[] = [];
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  const writer = draftWriter(
    async (current) => {
      calls.push(current.fields.source ?? "");
      if (calls.length === 1) await wait;
      if (calls.length === 2) throw new Error("offline");
    },
    (state) => states.push(state),
  );
  writer.queue(draft, true);
  for (const source of ["first", "last"]) writer.queue({ ...draft, fields: { ...base, source } }, false);
  assert.deepEqual(calls, [""]);
  release();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(states.at(-1), "failed");
  await writer.flush();
  assert.deepEqual(calls, ["", "last", "last"]);
  assert.equal(states.at(-1), "saved");
});

function locatedScore(slug: string, longitude: number, latitude = 51): MapAssessment {
  return {
    published: true,
    percentage_rated: 100,
    score_total: 75,
    municipality: {
      name: slug,
      slug,
      ars: null,
      municipality_type: "big_city",
      geolocation: { type: "Point", coordinates: [longitude, latitude] },
    },
  };
}

test("municipality markers span pixel cell boundaries and split at higher zoom without chaining distant points", () => {
  const scores = [locatedScore("a", 4.7), locatedScore("b", 4.9), locatedScore("c", 9.6), locatedScore("d", 9.6)];
  function groups(items: MapAssessment[], scale: number) {
    return municipalityMarkers(items, false, ([lat, lng]) => ({ x: lng * scale, y: lat * scale })).map((group) => ({
      anchor: group.anchor,
      towns: group.scores.map((s) => s.municipality.slug),
    }));
  }
  assert.deepEqual(groups(scores, 10), [
    { anchor: [51, 4.7], towns: ["a", "b"] },
    { anchor: [51, 9.6], towns: ["c", "d"] },
  ]);
  assert.deepEqual(groups([...scores].reverse(), 10), groups(scores, 10));
  assert.deepEqual(
    groups(scores, 300).map((group) => group.towns),
    [["a"], ["b"], ["c", "d"]],
  );
});

test("municipality marker counts respect publication, progress and coordinate validity before grouping", () => {
  const scores = [
    locatedScore("complete", 10),
    { ...locatedScore("draft", 10), published: false, score_total: null },
    { ...locatedScore("partial", 10), percentage_rated: 12.5, score_total: null },
    { ...locatedScore("empty", 10), percentage_rated: 0 },
    locatedScore("invalid", 181),
    locatedScore("missing", Number.NaN),
  ];
  const slugs = (includeUnfinished: boolean) =>
    municipalityMarkers(scores, includeUnfinished, () => ({ x: 0, y: 0 })).flatMap((marker) =>
      marker.scores.map((s) => s.municipality.slug),
    );
  assert.deepEqual(slugs(false), ["complete"]);
  assert.deepEqual(slugs(true), ["complete", "draft", "partial"]);
});

test("map progress rounds to one localized decimal without implying completion", () => {
  const german = createMapProgressFormatter("de-DE");
  assert.equal(german(13.51351), "13,5");
  assert.equal(german(2.77778), "2,8");
  assert.equal(german(25), "25");
  assert.equal(german(0.001), "<0,1");
  assert.equal(german(99.999), ">99,9");
  assert.equal(german(100), "100");
  assert.equal(createMapProgressFormatter("en-GB")(13.51351), "13.5");
  assert.equal(createMapProgressFormatter("it-IT")(13.51351), "13,5");
});

test("report names preserve Unicode, use the latest assessment date in Berlin and cannot inject headers or paths", () => {
  const name = reportFilename("München / Süd\r\n\u202e", ["2026-01-01T23:30:00Z", "2025-01-01", null], "Bewertung");
  assert.equal(name, "StadtLandKlima-Bewertung_München_Süd_vom-2026-01-02.pdf");
  const disposition = inlinePdfDisposition(name);
  assert.match(disposition, /^inline; filename="StadtLandKlima-Bewertung_Munchen_Sud_/);
  assert.match(disposition, /filename\*=UTF-8''StadtLandKlima-Bewertung_M%C3%BCnchen_S%C3%BCd/);
  assert.doesNotMatch(disposition, /[\r\n]/);
  assert.match(reportFilename("", ["invalid"], "Wahlcheck"), /Wahlcheck_Kommune_vom-unbekannt.pdf$/);
});

test("canonical ranks exclude drafts and incomplete assessments, compare numeric ties and preserve competition gaps", () => {
  const make = (id: string, score_total: number | string, name: string, extra = {}) => ({
    id,
    score_total,
    rank: -1,
    published: true,
    percentage_rated: 100,
    municipality: { status: "published", name },
    ...extra,
  });
  const ranked = municipalityRanks([
    make("b", 80, "Beta"),
    make("a", "80.00000", "Alpha"),
    make("c", 70, "Gamma"),
    make("d", 100, "Draft", { published: false }),
    make("e", 100, "Incomplete", { percentage_rated: 99 }),
    make("f", 100, "Private parent", { municipality: { status: "draft", name: "Private" } }),
  ]);
  assert.deepEqual(
    [...ranked],
    [
      ["a", 1],
      ["b", 1],
      ["c", 3],
    ],
  );
});

test("PDF category ranks show the leaders and immediate neighbours once, without a separate bottom list", () => {
  const town = (id: number, population = 100000) => ({
    id,
    rank: id + 30,
    published: true,
    percentage_rated: 100,
    score_total: 100 - id,
    municipality: {
      slug: String(id),
      name: "City " + id,
      population,
      status: "published",
      municipality_type: "small_city",
    },
  });
  const cities = Array.from({ length: 10 }, (_, index) => town(index + 1)).reverse();
  const data = [...cities, town(0, 99999), { ...town(-1), published: false }, { ...town(-2), percentage_rated: 99 }];
  const ranks = (id: number) => categoryComparison(data, String(id))?.rows.map((row) => row.rank);
  assert.deepEqual(ranks(1), [1, 2, 3]);
  assert.deepEqual(ranks(3), [1, 2, 3, 4]);
  assert.deepEqual(ranks(4), [1, 2, 3, 4, 5]);
  assert.deepEqual(ranks(7), [1, 2, 3, 6, 7, 8]);
  assert.deepEqual(ranks(10), [1, 2, 3, 9, 10]);
  assert.deepEqual(ranks(0), [1]);
  const comparison = categoryComparison(data, "7")!;
  assert.equal(comparison.total, 10);
  assert.equal(comparison.category, "big_city");
  assert.equal(comparison.rank, 7);
  assert.deepEqual(
    comparison.rows.filter((row) => row.gap).map((row) => row.rank),
    [6],
  );
  assert.deepEqual(
    comparison.rows.filter((row) => row.current).map((row) => row.name),
    ["City 7"],
  );
  assert.equal(categoryComparison(data, "-1"), null);
  assert.equal(categoryComparison(data, "missing"), null);
  const cluster = cities.map((city) => ([5, 6, 7].includes(city.id) ? { ...city, score_total: 94 } : city));
  assert.deepEqual(
    categoryComparison(cluster, "6")?.rows.map((row) => [row.name, row.rank, row.gap]),
    [
      ["City 1", 1, false],
      ["City 2", 2, false],
      ["City 3", 3, false],
      ["City 4", 4, false],
      ["City 6", 5, true],
      ["City 8", 8, true],
    ],
  );
  const tie = categoryComparison([town(3), { ...town(2), score_total: "99.00" }, town(1)], "2")!;
  assert.deepEqual(
    tie.rows.map((row) => [row.name, row.rank]),
    [
      ["City 1", 1],
      ["City 2", 1],
      ["City 3", 3],
    ],
  );
  assert.equal(tie.rank, 1);
});

test("participation includes partial percentages below one, counts each municipality once and exposes only grouped totals", () => {
  const counts = participationCounts(
    [
      { id: "first", state: "A", population: 100000 },
      { id: "second", state: "A", municipality_type: "big_city" },
      { id: "third", state: "B", population: 99999 },
      { id: "missing", state: "B", population: 1 },
    ],
    [
      { municipality: "first", percentage_rated: 0.01 },
      { municipality: "second", percentage_rated: 100 },
      { municipality: "second", percentage_rated: 75 },
      { municipality: "third", percentage_rated: null },
      { municipality: "ineligible", percentage_rated: 100 },
    ],
  );
  assert.deepEqual(counts, [
    { state: "A", type: "big_city", total: 2, completed: 1, inProgress: 1 },
    { state: "B", type: "small_city", total: 2, completed: 0, inProgress: 0 },
  ]);
});

test("dashboard progress predicates scope each percentage to the same catalogue and require an administrator", () => {
  const yaml = frontend("yaml");
  const dashboard = yaml.parse(
    readFileSync(new URL("../../../src/directus/dashboards/Allgemein.yaml", import.meta.url), "utf8"),
  );
  for (const catalog of ["aktuell", "beta"]) {
    const catalog_version = catalog === "beta" ? { name: { _eq: "beta" } } : { isCurrentFrontend: { _eq: true } };
    function progressFilter(state: string) {
      const { filter } = dashboard.panels.find(
        (p: { name: string }) => p.name === `Davon ${state} (${catalog})`,
      ).options;
      assert.deepEqual(filter.localteam_id, { admin_id: { _nnull: true } });
      assert.deepEqual(filter.status, { _in: ["draft", "published"] });
      return filter;
    }
    assert.deepEqual(progressFilter("fertig").scores, { catalog_version, percentage_rated: { _gte: 100 } });
    assert.deepEqual(progressFilter("in Arbeit").scores, { catalog_version, percentage_rated: { _gt: 0, _lt: 100 } });
    assert.deepEqual(progressFilter("noch nicht angefangen")._or, [
      { scores: { _none: { catalog_version } } },
      { scores: { catalog_version, percentage_rated: { _null: true } } },
      { scores: { catalog_version, percentage_rated: { _lte: 0 } } },
    ]);
  }
});

test("project recommendations select distinct published neighbours and alternatives using real metadata", () => {
  const project = (slug: string, more = {}) => ProjectSignals.parse({ slug, status: "published", ...more });
  const seed = project("seed", {
    sectors: ["solar"],
    state: "A",
    organisation: 12,
    public_impact_effects: ["role_model"],
  });
  const same = project("same", { sectors: ["solar"] });
  const impact = project("impact", { public_impact_effects: ["role_model"] });
  const organisation = project("team", { organisation: 12 });
  const other = project("other", { sectors: ["mobility"] });
  const preview = project("preview", { profile_stage: "preview", sectors: ["solar"] });
  const pool = [seed, seed, same, impact, organisation, other, preview, project("empty")];
  assert.deepEqual(
    recommendProjects("seed", pool, () => 0.6),
    { similar: "same", different: "other" },
  );
  assert.equal(recommendProjects("seed", pool, () => 0.99).similar, "team");
  assert.equal(recommendProjects("seed", [seed, impact]).similar, "impact");
  assert.deepEqual(recommendProjects("seed", [seed, preview, project("empty")]), { similar: null, different: null });
  assert.deepEqual(recommendProjects("unknown", pool), { similar: null, different: null });
  assert.deepEqual(
    [same, preview, project("submit"), project("tours")].filter(isProjectDestination).map((row) => row.slug),
    ["same"],
  );
  assert(!ProjectSignals.safeParse({ ...seed, status: "draft" }).success);
  assert(!ProjectSignals.safeParse({ ...seed, slug: "../register" }).success);
});

test("the assessment filter rejects injected dates and tracks real edits through review", async () => {
  const context = {
    getSchema: async () => ({
      collections: { ratings_measures: { fields: { assessment_edited_at: {}, rating_cleared_at: {} } } },
    }),
    services: {
      ItemsService: class {
        async readByQuery() {
          return [{ rating: "0.5", source: "same" }];
        }
      },
    },
  } as unknown as Parameters<typeof markAssessmentEdit>[3];
  async function edit(payload: Record<string, unknown>, keys = ["one"]) {
    await markAssessmentEdit(payload, keys, undefined, context);
    return payload;
  }
  assert.deepEqual(
    await edit({ internal_note: "hidden", assessment_edited_at: "forged", rating_cleared_at: "forged" }),
    { internal_note: "hidden" },
  );
  assert.equal((await edit({ rating: 0.5, source: "same" })).assessment_edited_at, undefined);
  assert.ok((await edit({ source: "new" })).assessment_edited_at);
  assert.ok((await edit({ rating: "0" }, [])).assessment_edited_at);
  assert.ok((await edit({ rating: null })).rating_cleared_at);
  assert.equal((await edit({ rating: "1" })).is_correction, false);
  assert.equal((await edit({ rating: "1", is_correction: true })).is_correction, true);
});

function assessmentFixture() {
  const score = {
    id: "score",
    published: true,
    percentage_rated: 100,
    score_total: 50,
    date_updated: "2026-01-01T12:00:00Z",
    date_created: "2025-01-01T12:00:00Z",
    municipality: { status: "published", localteam_id: "team" },
    catalog_version: { id: "catalog", hidden: false },
  };
  const rating = {
    id: "rating",
    rating: "0.5" as string | null,
    rating_cleared_at: null as string | null,
    applicable: true,
    current_progress: "Published text",
    source: null,
    why_not_applicable: null,
    date_updated: "2026-01-02T12:00:00Z",
    assessment_edited_at: null as string | null,
    date_created: null,
    measure_id: { id: "measure", sector: "energy", weight: "1" },
  };
  const entries: Record<string, any>[] = [];
  class ItemsService {
    constructor(readonly collection: string) {}
    async readByQuery(query: Record<string, any>) {
      if (this.collection === "municipality_scores") return [score];
      if (this.collection === "ratings_measures") {
        assert.deepEqual(query.filter._and, [
          { measure_id: { catalog_version: { _eq: score.catalog_version.id } } },
          { measure_id: { status: { _eq: "published" } } },
        ]);
        return [rating];
      }
      if (query.filter.event_key) return entries.filter((entry) => entry.event_key === query.filter.event_key._eq);
      return entries.slice(-1);
    }
    async updateOne(id: string, patch: Record<string, unknown>, options: { emitEvents: boolean }) {
      assert.equal(this.collection, "municipality_rating_updates");
      assert.deepEqual(Object.keys(patch), ["assessment_snapshot"]);
      assert.equal(options.emitEvents, false);
      Object.assign(
        entries.find((entry) => entry.id === id)!,
        patch,
      );
    }
    async createOne(entry: Record<string, any>) {
      entries.push({ ...entry, id: String(entries.length + 1) });
    }
  }
  type Context = Parameters<typeof recordRatingHistory>[0];
  const context = {
    services: { ItemsService },
    getSchema: async () => ({ collections: { municipality_rating_updates: {} } }),
  } as unknown as Context;
  return { score, rating, entries, context };
}

test("restoring an identical assessment resumes comparisons without a public history entry", async () => {
  for (const mode of ["update", "startup"] as const) {
    const { score, rating, entries, context } = assessmentFixture();
    await recordRatingHistory(context, {}, "initial");
    const { assessment_snapshot: initial, ...original } = entries[0]!;
    rating.rating = null;
    rating.rating_cleared_at = "2026-01-03T09:00:00Z";
    score.percentage_rated = 50;
    await recordRatingHistory(context);
    assert.equal(entries.length, 1);
    assert.equal(initial.measure.cleared, null);

    rating.rating = "0.5";
    rating.assessment_edited_at = "2026-01-04T09:00:00Z";
    score.percentage_rated = 100;
    await recordRatingHistory(context, {}, mode);
    await recordRatingHistory(context, {}, mode);
    assert.equal(entries.length, 1);
    const { assessment_snapshot: restored, ...unchanged } = entries[0]!;
    assert.deepEqual(unchanged, original);
    assert.equal(restored.measure.cleared, rating.rating_cleared_at);

    rating.rating = "0.75";
    rating.assessment_edited_at = "2026-01-05T09:00:00Z";
    score.score_total = 75;
    await recordRatingHistory(context);
    await recordRatingHistory(context);
    assert.equal(entries.length, 2);
    assert.deepEqual(entries[1]?.measure_changes, [
      { measure: "measure", before: 0.5, after: 0.75, at: "2026-01-05T09:00:00.000Z" },
    ]);
  }
});

test("startup never substitutes a changed assessment for a stored baseline", async () => {
  const { score, rating, entries, context } = assessmentFixture();
  await recordRatingHistory(context, {}, "initial");
  const original = JSON.stringify(entries);
  rating.rating = "0.75";
  rating.rating_cleared_at = "2026-01-03T09:00:00Z";
  score.score_total = 75;
  await recordRatingHistory(context, {}, "startup");
  assert.equal(JSON.stringify(entries), original);
  await recordRatingHistory(context);
  assert.equal(entries.length, 2);
  assert.equal(entries[1]?.measure_changes, null, "A different first value after a reset is not a movement");
});

test("assessment history seeds once, retains future changes and ignores metadata and unpublished assessments", async () => {
  const { score, rating, entries, context } = assessmentFixture();
  await recordRatingHistory(context, {}, "initial");
  await recordRatingHistory(context, {}, "initial");
  assert.equal(entries.length, 1);
  assert.equal(entries[0]?.kind, "initial");
  assert.equal(entries[0]?.occurred_at, "2026-01-02T12:00:00.000Z");
  assert.equal(entries[0]?.previous_total, null);
  assert.equal(entries[0]?.assessed_at, null);
  assert.equal(entries[0]?.measure_changes, null);
  const fingerprint = historyFingerprint(score, [rating]);
  rating.date_updated = "2026-01-03T12:00:00Z";
  score.date_updated = "2026-01-03T12:00:00Z";
  assert.equal(historyFingerprint(score, [rating]), fingerprint);
  await recordRatingHistory(context);
  assert.equal(entries.length, 1);
  rating.current_progress = "Revised published text";
  await recordRatingHistory(context);
  assert.equal(entries.length, 2);
  assert.equal(entries[1]?.previous_total, 50);
  assert.equal(entries[1]?.assessed_at, "2026-01-03T12:00:00.000Z");
  assert.equal(entries[1]?.measure_changes, null);
  assert(!JSON.stringify(entries).includes("Revised published text"));
  score.score_total = 60;
  rating.rating = "0.6";
  rating.assessment_edited_at = "2026-01-04T09:00:00Z";
  rating.date_updated = "2026-01-04T12:00:00Z";
  await recordRatingHistory(context);
  score.score_total = 50;
  rating.rating = "0.5";
  rating.date_updated = "2026-01-05T12:00:00Z";
  await recordRatingHistory(context);
  assert.deepEqual(
    entries.map((entry) => entry.score_total),
    [50, 50, 60, 50],
  );
  assert.deepEqual(entries[2]?.measure_changes, [
    { measure: "measure", before: 0.5, after: 0.6, at: "2026-01-04T09:00:00.000Z" },
  ]);
  assert.deepEqual(entries[3]?.measure_changes, [
    { measure: "measure", before: 0.6, after: 0.5, at: "2026-01-05T12:00:00.000Z" },
  ]);
  score.published = false;
  rating.current_progress = "Secret";
  await recordRatingHistory(context);
  assert.equal(entries.length, 4);
  score.published = true;
  await recordRatingHistory(context, {}, "published");
  assert.equal(entries[4]?.kind, "published");
  assert.equal(entries[0]?.score_total, 50);
  assert.ok(entries.every((entry) => !JSON.stringify(entry).includes("Secret")));
  score.date_updated = "2026-01-06T12:00:00Z";
  await recordRatingHistory(context, {}, "published");
  assert.equal(entries.at(-1)?.assessed_at, null);
  assert.equal(entries.at(-1)?.measure_changes, null);
  Object.assign(rating, { rating: "0", is_correction: true });
  await recordRatingHistory(context);
  assert.equal(entries.at(-1)?.measure_changes, null);
  Object.assign(rating, { rating: "1", is_correction: false });
  await recordRatingHistory(context);
  assert.deepEqual(entries.at(-1)?.measure_changes, [
    { measure: "measure", before: 0, after: 1, at: "2026-01-05T12:00:00.000Z" },
  ]);
  Object.assign(rating, { rating: null, applicable: false });
  await recordRatingHistory(context);
  assert.equal(entries.at(-1)?.measure_changes, null);
  Object.assign(rating, { rating: "1", applicable: true });
  await recordRatingHistory(context);
  assert.equal(entries.at(-1)?.measure_changes, null);
  Object.assign(rating, { rating: "0", rating_cleared_at: "2026-01-05T18:00:00Z" });
  await recordRatingHistory(context);
  assert.equal(entries.at(-1)?.measure_changes, null, "An unpublished reset breaks the comparison");
  rating.measure_id.weight = "2";
  await recordRatingHistory(context);
  assert.equal(entries.at(-1)?.assessed_at, null);
});

function publicHistory(rows: unknown[], allowed = true) {
  const module = { exports: {} as { default: (event: unknown) => Promise<any> } };
  const source = readFileSync(
    new URL("../../../src/frontend/server/api/public/municipality-updates.get.ts", import.meta.url),
    "utf8",
  );
  const commands: Record<string, any>[] = [];
  const h3 = {
    defineEventHandler: (fn: unknown) => fn,
    getQuery: (event: { query?: unknown }) => event.query ?? {},
    setResponseHeader() {},
    createError: (value: object) => Object.assign(new Error("invalid"), value),
  };
  const dependencies: Record<string, unknown> = {
    h3,
    zod: frontend("zod"),
    "@directus/sdk": {
      readItems: (collection: string, query: object) => {
        commands.push({ collection, query });
        return query;
      },
    },
    "~/shared/contracts/municipality": frontend("./shared/contracts/municipality.ts"),
    "~/shared/contracts/municipalityUpdates": frontend("./shared/contracts/municipalityUpdates.ts"),
    "~/server/utils/directusServerClient": { createDirectusServerClient: () => ({ request: async () => rows }) },
    "~/server/utils/cmsValue": { cmsRows: (value: unknown) => value },
    "~/server/utils/parseCms": {
      parseCms: (schema: { parse(value: unknown): unknown }, value: unknown) => schema.parse(value),
    },
    "~/server/utils/publicQuery": { queryText: (value: unknown) => value, queryLimit: () => 1 },
    "~/server/utils/rateLimit": { rateLimit: async () => allowed },
  };
  runInNewContext(
    ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
      .outputText,
    {
      module,
      exports: module.exports,
      Buffer,
      require: (id: string) => {
        assert.ok(id in dependencies, id);
        return dependencies[id];
      },
    },
  );
  return { handler: module.exports.default, commands };
}

test("history API rejects rate-limited reads before accessing Directus", async () => {
  const { handler, commands } = publicHistory([], false);
  await assert.rejects(handler({}), { statusCode: 429 });
  assert.equal(commands.length, 0);
});

test("history API checks current publication, strips internal fields, and paginates deterministically", async () => {
  const entry = {
    id: "11111111-1111-4111-8111-111111111111",
    occurred_at: "2026-01-01T12:00:00Z",
    kind: "initial",
    score_total: "50",
    previous_total: null,
    source_hash: "private",
    score: {
      published: true,
      percentage_rated: "100",
      municipality: { name: "Town", slug: "town", status: "published" },
      catalog_version: { name: "v2026", hidden: false },
    },
  };
  const second = { ...entry, id: "22222222-2222-4222-8222-222222222222" };
  const f = publicHistory([entry, second]);
  const result = await f.handler({ query: {} });
  assert.equal(result.updates.length, 1);
  assert.equal(result.updates[0].catalog, "v2026");
  assert.ok(result.nextCursor);
  assert.doesNotMatch(JSON.stringify(result), /source_hash|private|localteam/);
  await f.handler({ query: { cursor: result.nextCursor } });
  assert.equal(f.commands[1]?.query.filter._or[1].id._lt, entry.id);
  await assert.rejects(f.handler({ query: { cursor: "bad" } }), { statusCode: 400 });
  for (const score of [
    { ...entry.score, published: false },
    { ...entry.score, percentage_rated: 99 },
    { ...entry.score, municipality: { ...entry.score.municipality, status: "draft" } },
    { ...entry.score, catalog_version: { ...entry.score.catalog_version, hidden: true } },
  ]) {
    const hidden = publicHistory([{ ...entry, score }]);
    assert.equal((await hidden.handler({ query: {} })).updates.length, 0);
  }
});

test("sector social preview is a real 1200×630 PNG with bounded scores and escaped names", () => {
  const fontFiles = ["RobotoCondensed-Regular", "RobotoCondensed-Bold", "Inter-Regular"].map((file) =>
    fileURLToPath(new URL(`../../../src/frontend/server/assets/fonts/${file}.ttf`, import.meta.url)),
  );
  const font = { font: { fontFiles, loadSystemFonts: false } };
  const logo =
    "data:image/svg+xml;base64," +
    readFileSync(new URL("../../../src/frontend/assets/images/Stadt-Land-Klima-Logo.svg", import.meta.url), "base64");
  const art = { logo, flower: logo, wahlcheck: logo, font };
  const sectors = Array.from({ length: 7 }, (_, i) => ({ label: i ? "Buildings" : "<Energy>", score: i ? 75 : -4 }));
  const svg = socialSvg(
    {
      title: "Town <script>alert(1)</script>",
      section: "municipalities",
      caption: "Assessment",
      assessment: { percent: previewPercent(150, "en-GB"), sectors },
    },
    art,
  );
  assert.doesNotMatch(svg, /<script|<Energy>|href="https?:|NaN/);
  assert.match(svg, /&lt;script&gt;/);
  assert.match(svg, /100.0%/);
  assert.ok(svg.includes(logo));
  assert.equal(svg.match(/fill="#AFCA0B" d=/g)?.length, 6);
  assert.equal(svg.match(/stroke="#969696"/g)?.length, 7);
  for (const [section, accent] of [
    ["municipalities", "#AFCA0B"],
    ["projects", "#16BAE7"],
    ["tour", "#16BAE7"],
    ["measures", "#505050"],
    ["stats", "#F39200"],
    ["data", "#F39200"],
    ["news", "#339737"],
  ] as const) {
    const card = socialSvg({ section, caption: "Topic", title: "Long headline ".repeat(10) }, art);
    assert.ok(card.includes(`fill="${accent}"`), section);
    assert.ok(card.includes('<rect x="600" y="0" width="600" height="630"'));
    assert.match(card, /font-size="42">Topic</);
    assert.match(card, /…<\/text>/);
  }
  const cover = socialSvg({ section: "measures", title: "Test", photo: logo }, art);
  const frame = 'x="616" y="48" width="518" height="518"';
  assert.ok(cover.includes(`<rect ${frame}`));
  assert.ok(cover.includes(`${frame} preserveAspectRatio="xMidYMid meet"`));
  const background = socialSvg(
    {
      section: "municipalities",
      title: "Berlin",
      photo: logo,
      assessment: { percent: "50 %", sectors },
    },
    art,
  );
  assert.match(background, /linearGradient id="wash"/);
  assert.doesNotMatch(background, /Maßnahmenkatalog|undefined/);
  const quarter = sectorPreviewSvg([{ label: "Energy", score: 25 }], () => 30);
  assert.match(quarter, /r="46.4" fill="#F27C00"/);
  const { Resvg } = frontend("@resvg/resvg-js");
  const png = new Resvg(svg, font).render().asPng() as Buffer;
  assert.equal(png.subarray(1, 4).toString(), "PNG");
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 630);
});

test("municipality previews use the CMS asset origin and distinguish missing ratings from zero and N/A", () => {
  for (const baseURL of ["/backend", "https://cms.example.org", "https://cms.example.org/backend"]) {
    assert.equal(directusUrl({ defaults: { baseURL: baseURL + "/" } }, "assets/id"), baseURL + "/assets/id");
  }
  assert(isUnrated({ rating: null, applicable: null }));
  assert(isUnrated({ rating: null, applicable: true }));
  assert(!isUnrated({ rating: null, applicable: false }));
  assert(!isUnrated({ rating: 0, applicable: true }));
});

test("rating source documents accept bounded PDF files and only explicit citation fields", async () => {
  const { readCitation, isPdf } =
    await import("../../../src/directus/extensions/custom-slk-interfaces/src/rating-documents/validation.ts");
  const { MAX_DOCUMENT_BYTES, citationText } =
    await import("../../../src/directus/extensions/custom-slk-interfaces/src/rating-documents/document.ts");
  const citation = { title: "Klimaplan", document_date: "2026-02-28", locator: "Seite 4" };
  const encoded = (value: unknown) => encodeURIComponent(JSON.stringify(value));
  assert.deepEqual(readCitation(encoded(citation)), citation);
  assert.equal(citationText(citation), "Klimaplan, 2026-02-28, Seite 4");
  assert.equal(
    citationText({ ...citation, document_date: "2026-02-28T00:00:00.000Z" }),
    "Klimaplan, 2026-02-28, Seite 4",
  );
  assert.equal(citationText({ ...citation, document_date: null, locator: null }), "Klimaplan");
  for (const fields of [
    { title: " " },
    { locator: "s".repeat(161) },
    { title: "name\r\nheader" },
    { document_date: "2026-02-30" },
    { payload: "private" },
    { team: "other" },
    { title: "<script>" },
  ]) {
    assert.equal(readCitation(encoded({ ...citation, ...fields })), null);
  }
  assert.equal(readCitation("%"), null);
  const file = Buffer.from("%PDF-1.7\nxref\n0 1\n0000000000 65535 f \ntrailer\n<< /Size 1 >>\nstartxref\n9\n%%EOF\n");
  assert.equal(isPdf(file), true);
  assert.equal(isPdf(Buffer.from(file.toString().replace("startxref\n9", "startxref\n45"))), false);
  assert.equal(isPdf(Buffer.from(file.toString().replace("xref\n0 1", "1 0 obj\n0 1"))), true);
  assert.equal(isPdf(Buffer.from("<html>Document</html>")), false);
  assert.equal(isPdf(file.subarray(0, -6)), false);
  assert.equal(isPdf(Buffer.concat([file, Buffer.from("other data")])), false);
  assert.equal(isPdf(Buffer.concat([file, Buffer.alloc(MAX_DOCUMENT_BYTES), file])), false);
});
