/**
 * Geometry for the organisation diagram: a centre disc, an inner ring with one section per Team category
 * and an outer ring with one section per Team. Sections are plain annular (donut) segments.
 * Angles are in degrees, clockwise from 12 o'clock. Pure and SSR-safe.
 */

export const FLOWER = {
  size: 1000,
  centre: 500,
  core: 112,
  categoryRing: [118, 276] as const,
  teamRing: [282, 496] as const,
  gap: 6,
  /** Clearance between a label and the edges of its section. */
  labelPadding: 8,
  minCategoryAngle: 46,
  emptyCategoryWeight: 1,
} as const;

/** View model for one Team section in the organisation diagram. */
export type FlowerTeam = {
  key: string;
  label: string;
  color: string;
  completed: boolean;
  /** Renders the Germany map instead of a text label and links to the municipality map. */
  map: boolean;
  /** SVG path data (24 × 24) drawn above the label. */
  icon: string;
};
export type FlowerCategory = { key: string; label: string; color: string; teams: FlowerTeam[] };

export type FlowerTeamInput = {
  key: string;
  label: string;
  /** Relative angular share inside its category; defaults to 1. */
  weight?: number;
  /** Reserves the section for the map thumbnail instead of a label. */
  map?: boolean;
  /** Reserves room for an icon above the label. */
  icon?: boolean;
};

export type FlowerCategoryInput = {
  key: string;
  label: string;
  teams: readonly FlowerTeamInput[];
};

export type FlowerLabel = {
  x: number;
  y: number;
  /** 0 for horizontal labels; otherwise a straight label aligned with the ring, never upside down. */
  rotate: number;
  fontSize: number;
  lines: string[];
  /** Edge length of the icon stacked above the text; 0 without an icon. */
  icon: number;
};

export type FlowerMap = { x: number; y: number; scale: number };

export type FlowerTeamSection = {
  key: string;
  category: string;
  start: number;
  end: number;
  mid: number;
  path: string;
  label: FlowerLabel;
  map: FlowerMap | null;
};

export type FlowerCategorySection = {
  key: string;
  start: number;
  end: number;
  mid: number;
  path: string;
  label: FlowerLabel;
};

export type FlowerLayout = { categories: FlowerCategorySection[]; teams: FlowerTeamSection[] };

type Sector = { inner: number; outer: number; start: number; end: number };

const rad = (degrees: number) => (degrees * Math.PI) / 180;
const round = (value: number) => Math.round(value * 100) / 100;
const normalize = (angle: number) => ((angle % 360) + 360) % 360;

export function polar(radius: number, angle: number) {
  return {
    x: round(FLOWER.centre + radius * Math.sin(rad(angle))),
    y: round(FLOWER.centre - radius * Math.cos(rad(angle))),
  };
}

const point = (radius: number, angle: number) => {
  const { x, y } = polar(radius, angle);
  return `${x} ${y}`;
};

/** Splits 360° by weight while keeping every category at least `minCategoryAngle` wide. */
export function allocateAngles(weights: readonly number[], minimum: number = FLOWER.minCategoryAngle): number[] {
  if (!weights.length) return [];
  const floor = Math.min(minimum, 360 / weights.length);
  const fixed = new Set<number>();
  let angles = weights.map(() => 360 / weights.length);
  for (let pass = 0; pass <= weights.length; pass++) {
    const free = 360 - fixed.size * floor;
    const total = weights.reduce((sum, weight, index) => (fixed.has(index) ? sum : sum + weight), 0);
    angles = weights.map((weight, index) =>
      fixed.has(index) ? floor : total > 0 ? (free * weight) / total : free / (weights.length - fixed.size),
    );
    const below = angles.flatMap((angle, index) => (!fixed.has(index) && angle < floor ? [index] : []));
    if (!below.length) break;
    below.forEach((index) => fixed.add(index));
  }
  return angles;
}

/** Angle offset that keeps a gap of `half` user units from a radial edge at the given radius. */
const edgeOffset = (half: number, radius: number) => ((half / radius) * 180) / Math.PI;

/** A plain annular sector. Radial edges are offset by half the gap, so gaps keep an even width. */
export function sectionPath(inner: number, outer: number, start: number, end: number): string {
  const half = FLOWER.gap / 2;
  const outerStart = start + edgeOffset(half, outer);
  const outerEnd = end - edgeOffset(half, outer);
  const innerStart = start + edgeOffset(half, inner);
  const innerEnd = end - edgeOffset(half, inner);
  const large = (to: number, from: number) => (to - from > 180 ? 1 : 0);
  return [
    `M ${point(outer, outerStart)}`,
    `A ${outer} ${outer} 0 ${large(outerEnd, outerStart)} 1 ${point(outer, outerEnd)}`,
    `L ${point(inner, innerEnd)}`,
    `A ${inner} ${inner} 0 ${large(innerEnd, innerStart)} 0 ${point(inner, innerStart)}`,
    "Z",
  ].join(" ");
}

/** True when a point lies inside the sector with at least `padding` clearance from every edge. */
function insideSector(x: number, y: number, sector: Sector, padding: number) {
  const dx = x - FLOWER.centre;
  const dy = y - FLOWER.centre;
  const radius = Math.hypot(dx, dy);
  if (radius < sector.inner + padding || radius > sector.outer - padding) return false;
  const angle = normalize((Math.atan2(dx, -dy) * 180) / Math.PI);
  const span = sector.end - sector.start;
  const offset = normalize(angle - sector.start);
  if (span < 360 && offset > span) return false;
  if (span >= 360) return true;
  // Perpendicular distance to both radial edges, including half of the visual gap.
  const distance = (edge: number) => Math.abs(dx * Math.cos(rad(edge)) + dy * Math.sin(rad(edge)));
  const clearance = padding + FLOWER.gap / 2;
  return distance(sector.start) >= clearance && distance(sector.end) >= clearance;
}

/** Tests a rotated box centred at (x, y) by sampling its outline. */
function boxFits(x: number, y: number, width: number, height: number, rotate: number, sector: Sector, padding: number) {
  const cos = Math.cos(rad(rotate));
  const sin = Math.sin(rad(rotate));
  const steps = 6;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps - 0.5;
    for (const [u, v] of [
      [t * width, -height / 2],
      [t * width, height / 2],
      [-width / 2, t * height],
      [width / 2, t * height],
    ] as const) {
      if (!insideSector(x + u * cos - v * sin, y + u * sin + v * cos, sector, padding)) return false;
    }
  }
  return true;
}

/** Rotation for a straight label running along the ring at `mid`, kept upright. */
function tangentRotation(mid: number) {
  const angle = normalize(mid);
  return round(angle > 90 && angle < 270 ? angle - 180 : angle);
}

/**
 * Finds the position of the largest box (scaled by `scale`) that fits the sector, searching along the
 * bisector from the middle outward. Horizontal placement is always tried before the tangent fallback.
 */
function placeBox(sector: Sector, width: number, height: number, padding: number, allowTangent: boolean) {
  const mid = (sector.start + sector.end) / 2;
  const middle = (sector.inner + sector.outer) / 2;
  const half = (sector.outer - sector.inner) / 2;
  const offsets = [0, 0.15, -0.15, 0.3, -0.3, 0.45, -0.45].map((share) => middle + share * half);
  const rotations = allowTangent ? [0, tangentRotation(mid)] : [0];
  for (const rotate of rotations) {
    for (const radius of offsets) {
      const { x, y } = polar(radius, mid);
      if (boxFits(x, y, width, height, rotate, sector, padding)) return { x, y, rotate };
    }
  }
  return null;
}

const COMPOUND_STEMS = [
  "entwicklung",
  "management",
  "arbeit",
  "keit",
  "planung",
  "projekte",
  "vorstand",
  "office",
  "team",
];
const SOFT_HYPHEN = /­/g;

/** How a word longer than one line may be broken: not at all, at authored/compound boundaries, or anywhere. */
export type LabelBreakMode = "whole" | "compound" | "hard";

/** Breaks one over-long word, preferring authored soft hyphens and familiar German compound stems. */
function splitWord(word: string, maxChars: number, mode: LabelBreakMode): string[] | null {
  const plain = word.replace(SOFT_HYPHEN, "");
  if (plain.length <= maxChars) return [plain];
  if (mode === "whole") return null;
  const soft = [...word.matchAll(SOFT_HYPHEN)].map((match, index) => match.index - index);
  const stems = COMPOUND_STEMS.flatMap((stem) => {
    const index = plain.toLowerCase().lastIndexOf(stem);
    return index > 2 ? [index] : [];
  });
  const boundary = [...soft, ...stems].filter((index) => index >= 3 && index <= maxChars - 1).sort((a, b) => b - a)[0];
  if (boundary === undefined && mode === "compound") return null;
  const cut = boundary ?? maxChars - 1;
  const rest = splitWord(plain.slice(cut), maxChars, mode);
  return rest ? [`${plain.slice(0, cut)}-`, ...rest] : null;
}

/** Greedy word wrap; returns null when the label cannot be wrapped in the requested break mode. */
export function wrapLabel(label: string, maxChars: number, mode: LabelBreakMode = "hard"): string[] | null {
  const lines: string[] = [];
  // Existing hyphens are break opportunities that keep their hyphen on the first line.
  const words = label
    .trim()
    .split(/\s+/)
    .flatMap((word) => word.split(/(?<=-)(?=.)/))
    .filter(Boolean);
  for (const word of words) {
    const parts = splitWord(word, maxChars, mode);
    if (!parts) return null;
    for (const part of parts) {
      const last = lines.at(-1);
      if (last !== undefined && !last.endsWith("-") && `${last} ${part}`.length <= maxChars)
        lines[lines.length - 1] = `${last} ${part}`;
      else lines.push(part);
    }
  }
  return lines;
}

/** Average advance of the condensed heading face, as a share of the font size. */
const CHAR_WIDTH = 0.48;
export const LABEL_LINE_HEIGHT = 1.12;
/** Icon edge and the gap below it, as shares of the label font size. */
export const LABEL_ICON = { size: 1.3, gap: 0.25 } as const;

const iconSize = (fontSize: number) => Math.round(fontSize * LABEL_ICON.size);
/** Height of a label block: the icon and its gap, then the text lines. */
export const labelHeight = (fontSize: number, lines: number, icon: boolean) =>
  lines * fontSize * LABEL_LINE_HEIGHT + (icon ? iconSize(fontSize) + fontSize * LABEL_ICON.gap : 0);
export const LABEL_SIZES = {
  team: { max: 40, min: 18 },
  category: { max: 40, min: 22 },
} as const;

/** Distinct wrappings of a label, from the fewest lines to the most. */
function wrappings(label: string, mode: LabelBreakMode) {
  const seen = new Set<string>();
  const result: string[][] = [];
  for (let maxChars = label.length; maxChars >= 4; maxChars--) {
    const lines = wrapLabel(label, maxChars, mode);
    if (!lines || lines.length > 4) continue;
    const key = lines.join("\n");
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(lines);
  }
  return result;
}

type FitOptions = { allowTangent?: boolean; preferWhole?: boolean; icon?: boolean };

/** Break modes tried in order: category names stay unbroken before they break at all. */
const breakPasses = (preferWhole: boolean): (readonly LabelBreakMode[])[] =>
  preferWhole
    ? [["whole"], ["whole", "compound"], ["whole", "compound", "hard"]]
    : [
        ["whole", "compound"],
        ["whole", "compound", "hard"],
      ];

/** Places a label at exactly `fontSize`, trying the given break modes; null when it does not fit. */
function placeLabel(
  label: string,
  sector: Sector,
  fontSize: number,
  modes: readonly LabelBreakMode[],
  icon: boolean,
  tangent: boolean,
): FlowerLabel | null {
  for (const mode of modes) {
    for (const lines of wrappings(label, mode)) {
      const textWidth = Math.max(...lines.map((line) => line.length)) * fontSize * CHAR_WIDTH;
      const width = Math.max(textWidth, icon ? iconSize(fontSize) : 0);
      const height = labelHeight(fontSize, lines.length, icon);
      const placed = placeBox(sector, width, height, FLOWER.labelPadding, tangent);
      if (placed) return { ...placed, fontSize, lines, icon: icon ? iconSize(fontSize) : 0 };
    }
  }
  return null;
}

/**
 * Fits a label into a section at the largest size: whole words first, then compound and hard breaks.
 * Horizontal text is preferred at every size; a straight, ring-aligned label is the fallback.
 */
export function fitLabel(
  label: string,
  sector: Sector,
  sizes: { max: number; min: number },
  { allowTangent = true, preferWhole = false, icon = false }: FitOptions = {},
): FlowerLabel {
  for (const tangent of allowTangent ? [false, true] : [false]) {
    for (const modes of breakPasses(preferWhole)) {
      for (let fontSize = sizes.max; fontSize >= sizes.min; fontSize -= 1) {
        const fitted = placeLabel(label, sector, fontSize, modes, icon, tangent);
        if (fitted) return fitted;
      }
    }
  }
  const mid = (sector.start + sector.end) / 2;
  return {
    ...polar((sector.inner + sector.outer) / 2, mid),
    rotate: tangentRotation(mid),
    fontSize: sizes.min,
    lines: (wrapLabel(label, 10) ?? [label]).slice(0, 4),
    icon: 0,
  };
}

/**
 * The largest font size at which every label of a ring fits horizontally, so the whole ring shares
 * exactly one size. Unbroken names are preferred over a larger size where `preferWhole` is set.
 */
export function uniformLabelSize(
  entries: readonly { label: string; sector: Sector; icon: boolean }[],
  sizes: { max: number; min: number },
  preferWhole = false,
): number {
  for (const modes of breakPasses(preferWhole)) {
    for (let fontSize = sizes.max; fontSize >= sizes.min; fontSize -= 1) {
      if (entries.every(({ label, sector, icon }) => placeLabel(label, sector, fontSize, modes, icon, false)))
        return fontSize;
    }
  }
  return sizes.min;
}

/** Largest horizontal placement of the Germany map (74 × 100 units) inside its section. */
function fitMap(sector: Sector, width: number, height: number): FlowerMap {
  for (let scale = 2.8; scale >= 0.6; scale -= 0.05) {
    const placed = placeBox(sector, width * scale, height * scale, FLOWER.labelPadding, false);
    if (placed) return { x: placed.x, y: placed.y, scale: round(scale) };
  }
  const { x, y } = polar((sector.inner + sector.outer) / 2, (sector.start + sector.end) / 2);
  return { x, y, scale: 0.6 };
}

/** Relative luminance of a #rrggbb colour (WCAG 2). */
function luminance(hex: string) {
  const channels = [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255);
  const [r, g, b] = channels.map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

export const LABEL_DARK = "#18222f";
export const LABEL_LIGHT = "#ffffff";

/** Picks the dark or white label colour with the higher contrast against a solid section colour. */
export function readableLabelColor(background: string) {
  if (!/^#[0-9a-f]{6}$/i.test(background)) return LABEL_DARK;
  const surface = luminance(background);
  const contrast = (text: number) => (Math.max(surface, text) + 0.05) / (Math.min(surface, text) + 0.05);
  return contrast(luminance(LABEL_DARK)) >= contrast(1) ? LABEL_DARK : LABEL_LIGHT;
}

export function layoutFlower(
  categories: readonly FlowerCategoryInput[],
  map: { width: number; height: number } = { width: 74, height: 100 },
): FlowerLayout {
  const weights = categories.map(({ teams }) =>
    Math.max(
      FLOWER.emptyCategoryWeight,
      teams.reduce((sum, team) => sum + (team.weight ?? 1), 0),
    ),
  );
  const angles = allocateAngles(weights);
  const [categoryInner, categoryOuter] = FLOWER.categoryRing;
  const [teamInner, teamOuter] = FLOWER.teamRing;
  // Centre the first category at the top.
  let cursor = -(angles[0] ?? 0) / 2;
  const categorySectors: { key: string; label: string; sector: Sector }[] = [];
  const spans: { team: FlowerTeamInput; category: string; sector: Sector }[] = [];
  categories.forEach((category, index) => {
    const span = angles[index] ?? 0;
    const start = cursor;
    const end = cursor + span;
    cursor = end;
    categorySectors.push({
      key: category.key,
      label: category.label,
      sector: { inner: categoryInner, outer: categoryOuter, start, end },
    });
    const total = category.teams.reduce((sum, team) => sum + (team.weight ?? 1), 0);
    let teamCursor = start;
    for (const team of category.teams) {
      const teamSpan = total > 0 ? (span * (team.weight ?? 1)) / total : 0;
      spans.push({
        team,
        category: category.key,
        sector: { inner: teamInner, outer: teamOuter, start: teamCursor, end: teamCursor + teamSpan },
      });
      teamCursor += teamSpan;
    }
  });

  // Every label of a ring uses exactly one size: the largest at which all of them fit.
  const categorySize = uniformLabelSize(
    categorySectors.map(({ label, sector }) => ({ label, sector, icon: false })),
    LABEL_SIZES.category,
    true,
  );
  const labelled = spans
    .filter(({ team }) => !team.map)
    .map(({ team, sector }) => ({ label: team.label, sector, icon: Boolean(team.icon) }));
  const teamSize = uniformLabelSize(labelled, LABEL_SIZES.team);

  return {
    categories: categorySectors.map(({ key, label, sector }) => ({
      key,
      start: sector.start,
      end: sector.end,
      mid: (sector.start + sector.end) / 2,
      path: sectionPath(sector.inner, sector.outer, sector.start, sector.end),
      label: fitLabel(label, sector, { max: categorySize, min: categorySize }, { preferWhole: true }),
    })),
    teams: spans.map(({ team, category, sector }) => ({
      key: team.key,
      category,
      start: sector.start,
      end: sector.end,
      mid: (sector.start + sector.end) / 2,
      path: sectionPath(sector.inner, sector.outer, sector.start, sector.end),
      label: fitLabel(team.label, sector, { max: teamSize, min: teamSize }, { icon: Boolean(team.icon) }),
      map: team.map ? fitMap(sector, map.width, map.height) : null,
    })),
  };
}

/** Identifies a diagram section for keyboard navigation: `category:<key>` or `team:<key>`. */
export type FlowerSectionId = `category:${string}` | `team:${string}`;

/**
 * Target of an arrow key in the diagram, or null when the key does not move. Left/Right move around the
 * current ring (clockwise is Right), Home/End jump to its ends, Up moves outward from a category to its
 * first Team and Down moves inward from a Team to its category.
 */
export function flowerNeighbour(layout: FlowerLayout, current: FlowerSectionId, key: string): FlowerSectionId | null {
  const separator = current.indexOf(":");
  const kind = current.slice(0, separator);
  const id = current.slice(separator + 1);
  const ring: FlowerSectionId[] =
    kind === "category"
      ? layout.categories.map((category) => `category:${category.key}` as const)
      : layout.teams.map((team) => `team:${team.key}` as const);
  const index = ring.indexOf(current);
  if (index < 0) return null;
  switch (key) {
    case "ArrowRight":
      return ring[(index + 1) % ring.length] ?? null;
    case "ArrowLeft":
      return ring[(index - 1 + ring.length) % ring.length] ?? null;
    case "Home":
      return ring[0] ?? null;
    case "End":
      return ring.at(-1) ?? null;
    case "ArrowUp": {
      if (kind !== "category") return null;
      const team = layout.teams.find((entry) => entry.category === id);
      return team ? `team:${team.key}` : null;
    }
    case "ArrowDown": {
      if (kind !== "team") return null;
      const team = layout.teams.find((entry) => entry.key === id);
      return team ? `category:${team.category}` : null;
    }
    default:
      return null;
  }
}

export const FLOWER_NAVIGATION_KEYS = ["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "Home", "End"] as const;
