/**
 * Geometry for the organisation "flower": a centre disc, one inner petal per Team category,
 * one outer petal per Team and one dot per member outside each Team petal.
 * Angles are in degrees, clockwise from 12 o'clock. Pure and SSR-safe.
 */

export const FLOWER = {
  size: 1000,
  centre: 500,
  core: 112,
  categoryRing: [122, 236] as const,
  teamRing: [246, 400] as const,
  tipBulge: 16,
  dotGap: 14,
  dotRadius: 4.6,
  dotPitch: 13,
  dotRowPitch: 12.5,
  dotMaxRadius: 490,
  gap: 7,
  corner: 13,
  minCategoryAngle: 46,
  emptyCategoryWeight: 1,
} as const;

/** View model for one Team petal in the organisation diagram. */
export type FlowerTeam = {
  key: string;
  label: string;
  color: string;
  completed: boolean;
  /** Renders the Germany outline instead of a text label. */
  map: boolean;
  members: { id: string; name: string }[];
};
export type FlowerCategory = { key: string; label: string; color: string; teams: FlowerTeam[] };

export type FlowerTeamInput = {
  key: string;
  label: string;
  memberCount: number;
  /** Relative angular share inside its category; defaults to 1. */
  weight?: number;
};

export type FlowerCategoryInput = {
  key: string;
  label: string;
  teams: readonly FlowerTeamInput[];
};

export type FlowerLabel = {
  x: number;
  y: number;
  rotate: number;
  fontSize: number;
  lines: string[];
};

export type FlowerDot = { x: number; y: number; index: number };

export type FlowerTeamPetal = {
  key: string;
  category: string;
  start: number;
  end: number;
  mid: number;
  path: string;
  label: FlowerLabel;
  /** Unit vector pointing away from the centre, for hover nudges. */
  direction: { x: number; y: number };
  /** Centre of the petal's body, for embedded thumbnails. */
  anchor: { x: number; y: number };
  dots: FlowerDot[];
  hiddenMembers: number;
  overflow: { x: number; y: number } | null;
};

export type FlowerCategoryPetal = {
  key: string;
  start: number;
  end: number;
  mid: number;
  path: string;
  labelPath: string;
  labelFontSize: number;
  direction: { x: number; y: number };
};

export type FlowerLayout = { categories: FlowerCategoryPetal[]; teams: FlowerTeamPetal[] };

const rad = (degrees: number) => (degrees * Math.PI) / 180;
const round = (value: number) => Math.round(value * 100) / 100;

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

function direction(angle: number) {
  return { x: round(Math.sin(rad(angle))), y: round(-Math.cos(rad(angle))) };
}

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

/**
 * A rounded annular sector. Radial edges are offset by half the gap in user units, so the gaps keep an
 * even width. `bulge` pushes the outer edge into a soft petal tip.
 */
export function petalPath(inner: number, outer: number, start: number, end: number, bulge = 0): string {
  const half = FLOWER.gap / 2;
  const corner = Math.min(FLOWER.corner, (outer - inner) / 3);
  const edge = (radius: number, angle: number, side: 1 | -1) => angle + (side * (half / radius) * 180) / Math.PI;
  const span = (radius: number) => ((end - start) * Math.PI * radius) / 180;
  const c0 = Math.min(corner, span(inner) / 3);
  const c1 = Math.min(corner, span(outer) / 3);
  const a0 = (radius: number) => edge(radius, start, 1);
  const a1 = (radius: number) => edge(radius, end, -1);
  const cornerAngle = (length: number, radius: number) => (length / radius) * (180 / Math.PI);
  const outerStart = a0(outer) + cornerAngle(c1, outer);
  const outerEnd = a1(outer) - cornerAngle(c1, outer);
  const innerStart = a0(inner) + cornerAngle(c0, inner);
  const innerEnd = a1(inner) - cornerAngle(c0, inner);
  const large = (to: number, from: number) => (to - from > 180 ? 1 : 0);
  let outerEdge: string;
  if (bulge > 0) {
    const mid = (outerStart + outerEnd) / 2;
    const halfSpan = rad((outerEnd - outerStart) / 2);
    const control = 2 * (outer + bulge) - outer * Math.cos(halfSpan);
    outerEdge = `Q ${point(control, mid)} ${point(outer, outerEnd)}`;
  } else {
    outerEdge = `A ${outer} ${outer} 0 ${large(outerEnd, outerStart)} 1 ${point(outer, outerEnd)}`;
  }
  return [
    `M ${point(outer - c1, a0(outer - c1))}`,
    `Q ${point(outer, a0(outer))} ${point(outer, outerStart)}`,
    outerEdge,
    `Q ${point(outer, a1(outer))} ${point(outer - c1, a1(outer - c1))}`,
    `L ${point(inner + c0, a1(inner + c0))}`,
    `Q ${point(inner, a1(inner))} ${point(inner, innerEnd)}`,
    `A ${inner} ${inner} 0 ${large(innerEnd, innerStart)} 0 ${point(inner, innerStart)}`,
    `Q ${point(inner, a0(inner))} ${point(inner + c0, a0(inner + c0))}`,
    "Z",
  ].join(" ");
}

/** Arc used as a text path. Lower-half arcs run counter-clockwise so their text stays upright. */
export function labelArc(radius: number, start: number, end: number): string {
  const mid = ((((start + end) / 2) % 360) + 360) % 360;
  const upright = mid <= 90 || mid >= 270;
  const large = end - start > 180 ? 1 : 0;
  return upright
    ? `M ${point(radius, start)} A ${radius} ${radius} 0 ${large} 1 ${point(radius, end)}`
    : `M ${point(radius, end)} A ${radius} ${radius} 0 ${large} 0 ${point(radius, start)}`;
}

const COMPOUND_STEMS = ["entwicklung", "management", "arbeit", "planung", "projekte", "vorstand", "office", "team"];
const SOFT_HYPHEN = /\u00ad/g;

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

const CHAR_WIDTH = 0.5;
const LINE_HEIGHT = 1.1;
const LABEL_SIZES = { max: 26, min: 15, shared: 19 } as const;

/** Fits a radial label into a petal: whole words first, then compound breaks, then hard breaks. */
export function fitTeamLabel(label: string, radialLength: number, arcWidth: number, maxSize: number = LABEL_SIZES.max) {
  const attempt = (fontSize: number, mode: LabelBreakMode) => {
    const maxChars = Math.max(4, Math.floor(radialLength / (fontSize * CHAR_WIDTH)));
    const lines = wrapLabel(label, maxChars, mode);
    return lines && lines.length * fontSize * LINE_HEIGHT <= arcWidth * 0.86 ? { fontSize, lines } : null;
  };
  // Prefer a large size with compound breaks over a tiny unbroken word; hard breaks are the last resort.
  for (let fontSize = Math.min(maxSize, LABEL_SIZES.max); fontSize >= LABEL_SIZES.min; fontSize -= 1) {
    const fitted = attempt(fontSize, "whole") ?? attempt(fontSize, "compound");
    if (fitted) return fitted;
  }
  for (let fontSize: number = LABEL_SIZES.max; fontSize >= LABEL_SIZES.min; fontSize -= 1) {
    const fitted = attempt(fontSize, "hard");
    if (fitted) return fitted;
  }
  const fontSize = LABEL_SIZES.min;
  const lines = wrapLabel(label, Math.floor(radialLength / (fontSize * CHAR_WIDTH))) ?? [label];
  return { fontSize, lines: lines.slice(0, 4) };
}

function teamLabelBounds(start: number, end: number) {
  const [inner, outer] = FLOWER.teamRing;
  const radius = (inner + outer) / 2;
  return { radius, radial: outer - inner - 26, width: ((end - start) * Math.PI * radius) / 180 - FLOWER.gap };
}

function teamLabel(label: string, start: number, end: number, maxSize: number): FlowerLabel {
  const { radius, radial, width } = teamLabelBounds(start, end);
  const mid = (start + end) / 2;
  const { fontSize, lines } = fitTeamLabel(label, radial, width, maxSize);
  const normalized = ((mid % 360) + 360) % 360;
  // Text runs outward on the right half and inward on the left half, so it never reads upside down.
  const rotate = normalized <= 180 ? normalized - 90 : normalized + 90;
  return { ...polar(radius, mid), rotate: round(rotate), fontSize, lines };
}

/** Places member dots on arcs beyond a petal tip, wrapping to further rows as needed. */
export function memberDots(count: number, start: number, end: number) {
  const dots: FlowerDot[] = [];
  const first = FLOWER.teamRing[1] + FLOWER.tipBulge + FLOWER.dotGap;
  const inset = 2.2;
  let radius = first;
  let index = 0;
  let lastRow: { radius: number; angles: number[] } | null = null;
  while (index < count && radius <= FLOWER.dotMaxRadius) {
    const usable = ((end - start - 2 * inset) * Math.PI * radius) / 180;
    const capacity = Math.max(1, Math.floor(usable / FLOWER.dotPitch) + 1);
    const inRow = Math.min(capacity, count - index);
    const step = inRow > 1 ? Math.min(FLOWER.dotPitch, usable / (inRow - 1)) : 0;
    const stepAngle = (step / radius) * (180 / Math.PI);
    const mid = (start + end) / 2;
    const angles = Array.from({ length: inRow }, (_, n) => mid + (n - (inRow - 1) / 2) * stepAngle);
    for (const angle of angles) dots.push({ ...polar(radius, angle), index: index++ });
    lastRow = { radius, angles };
    radius += FLOWER.dotRowPitch;
  }
  let hidden = count - dots.length;
  let overflow: { x: number; y: number } | null = null;
  if (hidden > 0 && lastRow) {
    // The final dot becomes a "+n" marker so the total remains discoverable.
    const replaced = dots.pop()!;
    hidden += 1;
    overflow = { x: replaced.x, y: replaced.y };
  }
  return { dots, hidden: Math.max(0, hidden), overflow };
}

export function layoutFlower(categories: readonly FlowerCategoryInput[]): FlowerLayout {
  const weights = categories.map(({ teams }) =>
    Math.max(
      FLOWER.emptyCategoryWeight,
      teams.reduce((sum, team) => sum + (team.weight ?? 1), 0),
    ),
  );
  const angles = allocateAngles(weights);
  const [categoryInner, categoryOuter] = FLOWER.categoryRing;
  const [teamInner, teamOuter] = FLOWER.teamRing;
  const labelRadius = (categoryInner + categoryOuter) / 2;
  // Centre the first category at the top of the flower.
  let cursor = -(angles[0] ?? 0) / 2;
  const categoryPetals: FlowerCategoryPetal[] = [];
  const spans: { team: FlowerTeamInput; category: string; start: number; end: number }[] = [];
  categories.forEach((category, index) => {
    const span = angles[index] ?? 0;
    const start = cursor;
    const end = cursor + span;
    cursor = end;
    const mid = (start + end) / 2;
    const arcLength = (span * Math.PI * labelRadius) / 180;
    categoryPetals.push({
      key: category.key,
      start,
      end,
      mid,
      path: petalPath(categoryInner, categoryOuter, start, end),
      labelPath: labelArc(labelRadius - 9, start + 1, end - 1),
      labelFontSize: round(
        Math.max(22, Math.min(34, (arcLength * 0.8) / Math.max(1, category.label.length * CHAR_WIDTH))),
      ),
      direction: direction(mid),
    });
    const total = category.teams.reduce((sum, team) => sum + (team.weight ?? 1), 0);
    let teamCursor = start;
    for (const team of category.teams) {
      const teamSpan = total > 0 ? (span * (team.weight ?? 1)) / total : 0;
      spans.push({ team, category: category.key, start: teamCursor, end: teamCursor + teamSpan });
      teamCursor += teamSpan;
    }
  });
  // One shared label size keeps the ring calm; only labels that cannot fit it become smaller.
  const fitted = spans.map(({ team, start, end }) => {
    const { radial, width } = teamLabelBounds(start, end);
    return fitTeamLabel(team.label, radial, width).fontSize;
  });
  const sharedSize = Math.max(LABEL_SIZES.shared, Math.min(LABEL_SIZES.max, ...fitted));
  const teams = spans.map(({ team, category, start, end }): FlowerTeamPetal => {
    const mid = (start + end) / 2;
    const { dots, hidden, overflow } = memberDots(team.memberCount, start, end);
    return {
      key: team.key,
      category,
      start,
      end,
      mid,
      path: petalPath(teamInner, teamOuter, start, end, FLOWER.tipBulge),
      label: teamLabel(team.label, start, end, sharedSize),
      direction: direction(mid),
      anchor: polar((teamInner + teamOuter) / 2 + 6, mid),
      dots,
      hiddenMembers: hidden,
      overflow,
    };
  });
  return { categories: categoryPetals, teams };
}
