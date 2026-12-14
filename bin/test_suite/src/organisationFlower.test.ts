import { test } from "node:test";
import assert from "node:assert/strict";
import {
  allocateAngles,
  FLOWER,
  fitTeamLabel,
  layoutFlower,
  memberDots,
  wrapLabel,
} from "../../../src/frontend/shared/organisationFlowerLayout.js";
import {
  LEGACY_TEAM_KEY_ALIASES,
  legacyTeamKeys,
  resolveTeamKey,
} from "../../../src/frontend/shared/organisationTeams.js";
import { LEGACY_ORGANISATION_TEAMS } from "../../../src/directus/cli/shared/organisationTeamMigration.js";

const categories = (projectTeams: number) => [
  {
    key: "coordination",
    label: "Koordination",
    teams: ["Planungsteam", "Vereinsvorstand", "Backoffice"].map((label, index) => ({
      key: `coordination-${index}`,
      label,
      memberCount: 4,
    })),
  },
  {
    key: "topic",
    label: "Thementeams",
    teams: [
      "Öffentlichkeitsarbeit",
      "Community Management",
      "Softwareentwicklung",
      "Maßnahmenentwicklung",
      "Finanzen",
    ].map((label, index) => ({ key: `topic-${index}`, label, memberCount: index * 5 })),
  },
  {
    key: "project",
    label: "Projektteams",
    teams: Array.from({ length: projectTeams }, (_, index) => ({
      key: `project-${index}`,
      label: `Erfolgsprojekte-Tour Ost ${2026 + index}`,
      memberCount: 3,
    })),
  },
  {
    key: "local",
    label: "Lokalteams",
    teams: [{ key: "localteams", label: "Lokalteams", memberCount: 120, weight: 1.6 }],
  },
];

test("flower categories cover the full circle and stay aligned with their Team petals", () => {
  for (const projectTeams of [0, 1, 2, 6, 12]) {
    const layout = layoutFlower(categories(projectTeams));
    assert.equal(layout.categories.length, 4);
    assert.equal(layout.teams.length, 9 + projectTeams);
    const first = layout.categories[0]!;
    const last = layout.categories.at(-1)!;
    assert.ok(Math.abs(last.end - first.start - 360) < 1e-6, `circle closes with ${projectTeams} project teams`);
    // Coordination is centred at the top.
    assert.ok(Math.abs(first.mid) < 1e-6);
    for (const category of layout.categories) {
      assert.ok(category.end - category.start >= Math.min(FLOWER.minCategoryAngle, 90) - 1e-6);
      const teams = layout.teams.filter((team) => team.category === category.key);
      if (!teams.length) continue;
      assert.ok(Math.abs(teams[0]!.start - category.start) < 1e-6);
      assert.ok(Math.abs(teams.at(-1)!.end - category.end) < 1e-6);
      for (const [index, team] of teams.entries()) {
        assert.ok(team.end > team.start);
        if (index) assert.ok(Math.abs(team.start - teams[index - 1]!.end) < 1e-6, "team petals do not overlap");
        assert.ok(team.path.startsWith("M ") && team.path.endsWith("Z"));
        assert.ok(!team.path.includes("NaN"));
      }
    }
  }
});

test("angle allocation keeps a visible minimum for empty or small categories", () => {
  const angles = allocateAngles([3, 5, 1, 1.6]);
  assert.ok(Math.abs(angles.reduce((sum, angle) => sum + angle, 0) - 360) < 1e-6);
  assert.ok(angles.every((angle) => angle >= FLOWER.minCategoryAngle - 1e-6));
  assert.deepEqual(allocateAngles([]), []);
});

test("team labels prefer whole words, then compound breaks, and keep one shared size", () => {
  assert.deepEqual(wrapLabel("Community Management", 12, "whole"), ["Community", "Management"]);
  assert.equal(wrapLabel("Maßnahmenentwicklung", 12, "whole"), null);
  assert.deepEqual(wrapLabel("Maßnahmenentwicklung", 12, "compound"), ["Maßnahmen-", "entwicklung"]);
  assert.deepEqual(wrapLabel("Erfolgsprojekte-Tour", 16, "whole"), ["Erfolgsprojekte-", "Tour"]);
  assert.deepEqual(wrapLabel("Soft­ware­team", 6, "compound"), ["Soft-", "ware-", "team"]);
  const fitted = fitTeamLabel("Softwareentwicklung", 128, 140);
  assert.ok(fitted.fontSize >= 15 && fitted.lines.every((line) => !line.includes("­")));
  const layout = layoutFlower(categories(2));
  const sizes = new Set(layout.teams.filter((team) => team.key !== "topic-0").map((team) => team.label.fontSize));
  assert.equal(sizes.size, 1, "regular labels share one size");
  for (const team of layout.teams) {
    const normalized = ((team.mid % 360) + 360) % 360;
    // Labels never read upside down.
    assert.ok(Math.abs((((team.label.rotate % 360) + 360) % 360) - 180) > 1e-6 || normalized === 90);
  }
});

test("member dots grow outward in rows and summarize overflow", () => {
  const few = memberDots(3, 0, 30);
  assert.equal(few.dots.length, 3);
  assert.equal(few.hidden, 0);
  assert.equal(few.overflow, null);
  const many = memberDots(500, 0, 20);
  assert.ok(many.dots.length < 500);
  assert.equal(many.dots.length + many.hidden, 500);
  assert.ok(many.overflow);
  for (const dot of many.dots) {
    const radius = Math.hypot(dot.x - FLOWER.centre, dot.y - FLOWER.centre);
    assert.ok(radius > FLOWER.teamRing[1] + FLOWER.tipBulge);
    assert.ok(radius <= FLOWER.dotMaxRadius + 0.1);
  }
  assert.deepEqual(memberDots(0, 0, 20).dots, []);
});

test("legacy Team keys resolve for old links, mail settings and the import migration", () => {
  assert.equal(resolveTeamKey("technik"), "software_development");
  assert.equal(resolveTeamKey("kassenwart"), "board");
  assert.equal(resolveTeamKey("nachhaltiges_nrw_2027"), "nachhaltiges_nrw_2027");
  assert.equal(resolveTeamKey("__proto__"), "__proto__");
  assert.deepEqual(legacyTeamKeys("board").sort(), ["kassenwart", "vorstand"]);
  // The CLI migration and the frontend aliases must describe the same renames.
  assert.deepEqual(
    Object.fromEntries(LEGACY_ORGANISATION_TEAMS.map(({ legacy, key }) => [legacy, key])),
    LEGACY_TEAM_KEY_ALIASES,
  );
});
