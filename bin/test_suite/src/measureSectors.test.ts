import { reportSectors } from "../../../src/directus/extensions/endpoint-pdf-service/src/polarChart.ts";
import { readFileSync } from "node:fs";
import { isSquareSectorSvg } from "../../../src/directus/extensions/shared/sectorIcon.ts";
import { calculateWahlcheckSectorScores } from "../../../src/frontend/shared/wahlcheckSectorScores.js";
import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateMunicipalityScores,
  calculateScores,
} from "../../../src/directus/extensions/hook-calc-score-and-ranks/src/calculateScores.ts";
import { polarRingLayout } from "../../../src/frontend/utils/polarRing.js";
import { sectorsForMeasures } from "../../../src/frontend/shared/contracts/sectors.js";

const a = "11111111-1111-4111-8111-111111111111";
const b = "22222222-2222-4222-8222-222222222222";
const measures = [
  { id: "shared-beta", sector_id: a, weight: 3 },
  { id: "zero", sector_id: a, weight: "1" },
  { id: "half", sector_id: b, weight: 2 },
  { id: "inapplicable", sector_id: b, weight: 2 },
  { id: "unrated", sector_id: b, weight: 2 },
  { id: "zero-weight", sector_id: b, weight: 0 },
];
const ratings = [
  { measure_id: "shared-beta", applicable: true, rating: 1 },
  { measure_id: "zero", applicable: true, rating: 0 },
  { measure_id: "half", applicable: true, rating: "0.5" },
  { measure_id: "inapplicable", applicable: false, rating: null },
  { measure_id: "unrated", applicable: true, rating: null },
  { measure_id: "zero-weight", applicable: true, rating: 1 },
];

test("score sync preserves stored scores until legacy sector slugs are linked", async () => {
  const reads: string[] = [];
  class ItemsService {
    constructor(readonly collection: string) {}
    async readByQuery(query: { fields: string[] }) {
      reads.push(this.collection);
      if (this.collection !== "measures") return [];
      assert.ok(query.fields.includes("sector") && query.fields.includes("sector_id"));
      return [{ id: "legacy", sector: "energy", sector_id: null, weight: 1 }];
    }
  }
  await calculateScores({ catalogVersionId: "legacy" }, {
    services: { ItemsService },
    getSchema: async () => ({}),
    logger: {},
  } as unknown as Parameters<typeof calculateScores>[1]);
  assert.deepEqual(reads, ["measures"]);
});

test("sector aggregation preserves weighted scores and unweighted completion", () => {
  const score = calculateMunicipalityScores(measures, ratings);
  assert.deepEqual(score, {
    percentage_rated: (5 / 6) * 100,
    score_points: 40,
    score_max: 60,
    score_total: (4 / 6) * 100,
    sector_scores: { [a]: 75, [b]: 50 },
  });
});

test("reassignment only changes the partition, and a missing sector still contributes to the total", () => {
  const measure = { id: "shared-beta", weight: 3 };
  const rating = { measure_id: "shared-beta", applicable: true, rating: 0.25 };
  const beta = calculateMunicipalityScores([{ ...measure, sector_id: a }], [rating, rating]);
  const release = calculateMunicipalityScores([{ ...measure, sector_id: b }], [rating, rating]);
  const unassigned = calculateMunicipalityScores([{ ...measure, sector_id: null }], [rating, rating]);
  assert.deepEqual(beta.sector_scores, { [a]: 25 });
  assert.deepEqual(release.sector_scores, { [b]: 25 });
  assert.deepEqual(unassigned.sector_scores, {});
  for (const score of [beta, release, unassigned]) {
    assert.equal(score.score_total, 25);
    assert.equal(score.percentage_rated, 100);
    assert.equal(score.score_max, 200);
  }
  assert.deepEqual(calculateMunicipalityScores([], []), {
    percentage_rated: 0,
    score_points: 0,
    score_max: 0,
    score_total: 0,
    sector_scores: {},
  });
});

test("the selected catalogue supplies the sectors, deduplicated and sorted independently of measure order", () => {
  const energy = { id: a, slug: "energy", title: "Energie", sort: 10 };
  const adaptation = { id: b, slug: "adaptation", title: "Anpassung", sort: 70 };
  const beta = [
    { sectorDetails: adaptation },
    { sectorDetails: null },
    { sectorDetails: energy },
    { sectorDetails: energy },
  ];
  assert.deepEqual(sectorsForMeasures(beta), [energy, adaptation]);
  assert.deepEqual(sectorsForMeasures([{ sectorDetails: adaptation }]), [adaptation]);
  assert.deepEqual(sectorsForMeasures([{ sectorDetails: null }]), []);
});

test("the polar ring keeps its large outline artwork and wraps complete labels along the original curve", () => {
  const labels = [
    "Energie",
    "Verkehr",
    "Landwirtschaft, Natur & Ernährung",
    "Industrie, Wirtschaft & Konsum",
    "Gebäude & Wärme",
    "Klimaschutzmanagement & Verwaltung",
  ];
  const entries = polarRingLayout(
    labels.map((label) => ({ label, mask: "outline.svg" })),
    (text) => text.length * 5,
  );
  assert.deepEqual(
    entries.map(({ lines }) => lines),
    [
      ["Energie"],
      ["Verkehr"],
      ["Landwirtschaft,", "Natur &", "Ernährung"],
      ["Industrie,", "Wirtschaft &", "Konsum"],
      ["Gebäude &", "Wärme"],
      ["Klimaschutz-", "management &", "Verwaltung"],
    ],
  );
  assert.ok(entries.every(({ scale, icon }) => scale === 1 && icon.size >= 60));
  for (const [index, { icon }] of entries.entries()) {
    const angle = Math.atan2(icon.x + icon.size / 2 - 160, 160 - icon.y - icon.size / 2);
    assert.equal(Math.floor(((angle + 2 * Math.PI) % (2 * Math.PI)) / (Math.PI / 3)), index);
  }
});

test("PDF sector rings reuse the website layout and print outlines without changing the table artwork", () => {
  const sectors = ["energy", "transport", "agriculture", "industry", "buildings", "management"].map((id, i) => {
    const load = (suffix: string) =>
      readFileSync(new URL(`../../../src/frontend/public/icons/icon_category_${id}${suffix}.svg`, import.meta.url));
    return {
      id,
      title: id,
      report_title: "Table " + id,
      report_sort: 6 - i,
      score: i * 25,
      icon: load(""),
      icon_dark: load("-dark"),
    };
  });
  const report = reportSectors(sectors);
  const slots = polarRingLayout(
    sectors.map(({ title }) => ({ label: title, mask: "outline.svg" })),
    (text) => text.length * 5,
  );
  assert.deepEqual(
    report.map(({ ring }) => ring),
    slots,
  );
  assert.deepEqual(
    report.map(({ score }) => score),
    [0, 25, 50, 75, 100, 100],
  );
  for (const [i, sector] of report.entries()) {
    assert.equal(sector.id, sectors[i]!.id);
    assert.equal(sector.report_title, "Table " + sector.id);
    assert.deepEqual(Buffer.from(sector.icon!), sectors[i]!.icon);
    assert.ok(isSquareSectorSvg(sector.outline!));
    assert.match(sector.outline!, /fill: #101820/);
    assert.match(sector.outline!, /fill: none/);
  }
  assert.deepEqual(reportSectors([]), []);
  const [regular] = reportSectors([{ ...sectors[0]!, icon_dark: null }]);
  assert.equal(regular!.outline, null);
  assert.ok(regular!.icon);
  assert.ok(regular!.ring.icon.size < 60);
});

test("polar labels follow the selected order, including new sectors, long translations and empty catalogues", () => {
  const measure = (text: string) => text.length * 5;
  assert.deepEqual(polarRingLayout([], measure), []);
  const two = polarRingLayout([{ label: "Stadtgrün" }, { label: "Klimaanpassung", image: "icon.svg" }], measure);
  assert.deepEqual(
    two.map(({ lines }) => lines),
    [["Stadtgrün"], ["Klimaanpassung"]],
  );
  assert.ok(two[0]!.x > 160 && two[1]!.x < 160);
  const title = "Climate action management and administration";
  for (const count of [3, 6, 8]) {
    const labels = Array.from({ length: count }, (_, i) => (i === 0 ? title : String(i)));
    const ring = polarRingLayout(
      labels.map((label) => ({ label, mask: "outline.svg" })),
      measure,
    );
    assert.deepEqual(
      ring.map(({ lines }) => lines.join(" ")),
      labels,
    );
    assert.ok(ring.every(({ scale }) => scale > 0 && scale <= 1));
  }
});

test("Wahlcheck sector agreement preserves weighted percentages, valid answer zero and unanswered questions", () => {
  const questions = [
    { id: "q1", sector: "energy" },
    { id: "q2", sector: "energy" },
    { id: "q3", sector: "adaptation" },
    { id: "q4", sector: "unused" },
    { id: "q5", sector: null },
  ];
  const answers = [0, 2, 4, null, 0].map((response, i) => ({
    candidate: "candidate",
    question: `q${i + 1}`,
    response,
  }));
  const userAnswers = { q1: 0, q2: 4, q3: 0, q4: 1, q5: 1 };
  const double = new Set(["q2"]);
  const baseline = calculateWahlcheckSectorScores(questions, answers, userAnswers, double).get("candidate");
  assert.deepEqual(
    baseline?.map(({ percentage }) => percentage),
    [67, 0],
  );
  const migrated = questions.map((question) => ({
    ...question,
    sectorDetails: question.sector
      ? { id: `id-${question.sector}`, slug: question.sector, title: question.sector }
      : null,
  }));
  assert.deepEqual(
    calculateWahlcheckSectorScores(migrated, answers, userAnswers, double).get("candidate"),
    baseline?.map((row) => ({ ...row, sectorKey: `id-${row.sectorKey}` })),
  );
});

test("sector images require a square SVG without external or active content", () => {
  const svg = (attributes: string, content = "<path d='M0 0'/>") =>
    `<svg xmlns="http://www.w3.org/2000/svg" ${attributes}>${content}</svg>`;
  assert.equal(isSquareSectorSvg(svg('viewBox="0 0 283.46 283.46"')), true);
  assert.equal(isSquareSectorSvg(svg('width="144px" height="144"')), true);
  assert.equal(isSquareSectorSvg(svg('viewBox="0 0 144 72"')), false);
  assert.equal(isSquareSectorSvg(svg('viewBox="0 0 144 144" width="72" height="144"')), false);
  assert.equal(isSquareSectorSvg(svg('width="144" height="144"', '<image href="https://example.com/image"/>')), false);
  assert.equal(isSquareSectorSvg("not an SVG"), false);
});
