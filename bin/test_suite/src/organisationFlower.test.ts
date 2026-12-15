import { test } from "node:test";
import assert from "node:assert/strict";
import {
  allocateAngles,
  FLOWER,
  flowerNeighbour,
  LABEL_DARK,
  LABEL_ICON,
  LABEL_LIGHT,
  layoutFlower,
  readableLabelColor,
  sectionPath,
  wrapLabel,
} from "../../../src/frontend/shared/organisationFlowerLayout.js";
import {
  LEGACY_TEAM_KEY_ALIASES,
  legacyTeamKeys,
  ORGANISATION_CATEGORY_COLORS,
  resolveTeamKey,
} from "../../../src/frontend/shared/organisationTeams.js";
import { organisationTeamIcon } from "../../../src/frontend/shared/organisationTeamIcons.js";
import { LEGACY_ORGANISATION_TEAMS } from "../../../src/directus/cli/shared/organisationTeamMigration.js";

const categories = (projectTeams: number) => [
  {
    key: "coordination",
    label: "Koordination",
    teams: ["Planungsteam", "Vereinsvorstand", "Backoffice"].map((label, index) => ({
      key: `coordination-${index}`,
      label,
      icon: true,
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
    ].map((label, index) => ({ key: `topic-${index}`, label, icon: true })),
  },
  {
    key: "project",
    label: "Projektteams",
    teams: Array.from({ length: projectTeams }, (_, index) => ({
      key: `project-${index}`,
      label: `Erfolgsprojekte-Tour Ost ${2026 + index}`,
      icon: true,
    })),
  },
  {
    key: "local",
    label: "Lokalteams",
    teams: [{ key: "localteams", label: "Lokalteams", weight: 1.6, map: true }],
  },
];

test("diagram categories cover the full circle and stay aligned with their Team sections", () => {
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
        if (index) assert.ok(Math.abs(team.start - teams[index - 1]!.end) < 1e-6, "team sections do not overlap");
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

test("sections are plain annular segments without petal tips", () => {
  const path = sectionPath(FLOWER.teamRing[0], FLOWER.teamRing[1], 0, 40);
  // Two arcs joined by straight radial edges: no quadratic petal curves.
  assert.equal(path.match(/ A /g)?.length, 2);
  assert.ok(!path.includes("Q"));
  assert.ok(path.startsWith("M ") && path.endsWith("Z"));
});

test("labels are horizontal where possible, stay inside their section and share one size", () => {
  assert.deepEqual(wrapLabel("Community Management", 12, "whole"), ["Community", "Management"]);
  assert.equal(wrapLabel("Maßnahmenentwicklung", 12, "whole"), null);
  assert.deepEqual(wrapLabel("Maßnahmenentwicklung", 12, "compound"), ["Maßnahmen-", "entwicklung"]);
  assert.deepEqual(wrapLabel("Erfolgsprojekte-Tour", 16, "whole"), ["Erfolgsprojekte-", "Tour"]);
  assert.deepEqual(wrapLabel("Soft\u00adware\u00adteam", 6, "compound"), ["Soft-", "ware-", "team"]);
  const layout = layoutFlower(categories(2));
  const labelled = layout.teams.filter((team) => !team.map);
  assert.ok(
    labelled.every((team) => team.label.rotate === 0),
    "Team labels stay horizontal",
  );
  assert.ok(
    layout.categories.every((category) => category.label.rotate === 0),
    "category labels stay horizontal",
  );
  assert.ok(
    layout.categories.every((category) => category.label.lines.length === 1),
    "category names stay whole",
  );
  const sizes = new Set(labelled.map((team) => team.label.fontSize));
  assert.equal(sizes.size, 1, "all Team labels share exactly one size");
  assert.ok([...sizes][0]! >= 24, "the shared Team size stays large");
  assert.equal(new Set(layout.categories.map((category) => category.label.fontSize)).size, 1, "one category size");
  assert.deepEqual(wrapLabel("Öffentlichkeitsarbeit", 12, "compound"), ["Öffentlich-", "keitsarbeit"]);
  for (const team of labelled) {
    assert.ok(team.label.lines.every((line) => !line.includes("\u00ad")));
    const radius = Math.hypot(team.label.x - FLOWER.centre, team.label.y - FLOWER.centre);
    assert.ok(radius > FLOWER.teamRing[0] && radius < FLOWER.teamRing[1], `${team.key} label inside its ring`);
  }
  // Many project Teams fall back to straight, ring-aligned labels but never read upside down.
  const crowded = layoutFlower(categories(12)).teams.filter((team) => !team.map);
  assert.equal(new Set(crowded.map((team) => team.label.fontSize)).size, 1, "one size with many project Teams");
  for (const team of crowded) {
    const rotate = ((team.label.rotate % 360) + 360) % 360;
    assert.ok(rotate <= 90 || rotate >= 270, `${team.key} label is upright`);
  }
});

test("Team labels carry an icon above the text, sized with the label", () => {
  const layout = layoutFlower(categories(2));
  for (const team of layout.teams.filter((entry) => !entry.map)) {
    assert.equal(team.label.icon, Math.round(team.label.fontSize * LABEL_ICON.size), `${team.key} has an icon`);
  }
  assert.ok(
    layout.categories.every((category) => category.label.icon === 0),
    "category labels have no icon",
  );
  assert.ok(layout.teams.find((team) => team.map)!.label.icon === 0, "the map section has no icon");
  // Known Teams have their own icon; new Teams fall back to the category icon.
  assert.notEqual(organisationTeamIcon("software_development", "topic"), organisationTeamIcon("finances", "topic"));
  assert.equal(organisationTeamIcon("some_new_project", "project"), organisationTeamIcon("other_project", "project"));
  assert.match(organisationTeamIcon("board", "coordination"), /^[Mm][\d.\s,a-zA-Z-]+$/);
});

test("arrow keys move around a ring and between the rings", () => {
  const layout = layoutFlower(categories(2));
  // Right is clockwise and wraps; Left goes back; Home/End jump to the ends of the ring.
  assert.equal(flowerNeighbour(layout, "category:coordination", "ArrowRight"), "category:topic");
  assert.equal(flowerNeighbour(layout, "category:coordination", "ArrowLeft"), "category:local");
  assert.equal(flowerNeighbour(layout, "category:local", "ArrowRight"), "category:coordination");
  assert.equal(flowerNeighbour(layout, "team:topic-0", "Home"), "team:coordination-0");
  assert.equal(flowerNeighbour(layout, "team:topic-0", "End"), "team:localteams");
  assert.equal(flowerNeighbour(layout, "team:localteams", "ArrowRight"), "team:coordination-0");
  // Up leads outward to the category's first Team, Down back inward to the category.
  assert.equal(flowerNeighbour(layout, "category:topic", "ArrowUp"), "team:topic-0");
  assert.equal(flowerNeighbour(layout, "team:project-1", "ArrowDown"), "category:project");
  assert.equal(flowerNeighbour(layout, "team:project-1", "ArrowUp"), null);
  assert.equal(flowerNeighbour(layout, "category:topic", "ArrowDown"), null);
  assert.equal(flowerNeighbour(layout, "category:topic", "Tab"), null);
  // An empty category has no Team to move out to.
  assert.equal(flowerNeighbour(layoutFlower(categories(0)), "category:project", "ArrowUp"), null);
});

test("the Lokalteams section holds the map instead of a label", () => {
  const layout = layoutFlower(categories(2));
  const local = layout.teams.find((team) => team.key === "localteams")!;
  assert.ok(local.map && local.map.scale >= 1, "map fills its section");
  assert.ok(layout.teams.filter((team) => team.map).length === 1);
});

test("section labels pick the readable text colour", () => {
  assert.equal(readableLabelColor("#afca0b"), LABEL_DARK);
  // Category colours: yellow and orange take dark text, dark blue and dark green white text.
  assert.equal(readableLabelColor(ORGANISATION_CATEGORY_COLORS.coordination), LABEL_DARK);
  assert.equal(readableLabelColor(ORGANISATION_CATEGORY_COLORS.project), LABEL_DARK);
  assert.equal(readableLabelColor(ORGANISATION_CATEGORY_COLORS.topic), LABEL_LIGHT);
  assert.equal(readableLabelColor(ORGANISATION_CATEGORY_COLORS.local), LABEL_LIGHT);
  assert.equal(readableLabelColor("#9d9d9c"), LABEL_DARK);
  assert.equal(readableLabelColor("#006e94"), LABEL_LIGHT);
  assert.equal(readableLabelColor("#505050"), LABEL_LIGHT);
  assert.equal(readableLabelColor("not-a-colour"), LABEL_DARK);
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
