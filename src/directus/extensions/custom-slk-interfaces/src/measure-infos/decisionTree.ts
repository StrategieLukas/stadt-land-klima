import packagingTax from "./packagingTax.json";
import administration from "./trees/administration.json";
import agriculture from "./trees/agriculture.json";
import buildings from "./trees/buildings.json";
import energy from "./trees/energy.json";
import industry from "./trees/industry.json";
import transport from "./trees/transport.json";

export type Facts = { state: string | null; population?: number | null };
type AutomaticBranch = "yes" | "no" | "equal" | "missing";
type AutomaticCheck = {
  missing: string;
  visibleWhen?: AutomaticBranch | AutomaticBranch[];
  branchLabels?: Partial<Record<AutomaticBranch, string>>;
} & ({ fact: "state"; equals: string } | { fact: "population"; below: number; equal: string });
type Question = { label: string; yes: string; no: string; points?: number } & ({ fact?: undefined } | AutomaticCheck);
type Exclusion = { reason: string; law?: string; url?: string };
type Outcome =
  | { rating: string }
  | { review: string; allowManual?: boolean }
  | Exclusion
  | { bands: { min: number; next: string }[] };

export type Tree = {
  measure: string;
  catalogue: string;
  version: number;
  start: string;
  questions: Record<string, Question>;
  outcomes: Record<string, Outcome>;
};

// Static data bundled with the extension. All node types and transitions are
// exercised in the catalogue tests, including the missing-data branches.
export const trees = [
  ...administration,
  ...agriculture,
  ...buildings,
  ...energy,
  ...industry,
  ...transport,
  packagingTax,
] as Tree[];
export function treeFor(measure: unknown, catalogue: unknown) {
  return trees.find((tree) => tree.measure === measure && tree.catalogue === catalogue);
}

export const colours = {
  "0": "red",
  "0.25": "orange",
  "0.5": "yellow",
  "0.75": "light_green",
  "1": "green",
} as const;
export type Rating = keyof typeof colours;
const palettes: Record<string, Rating[]> = {
  "0": ["0", "1"],
  "1": ["0", "0.5", "1"],
  "2": ["0", "0.75", "1"],
  "3": ["0", "0.5", "0.75", "1"],
  "4": ["0", "0.25", "0.5", "0.75", "1"],
  "5": ["0", "0.25", "0.5", "1"],
  "6": ["0", "0.25", "1"],
  "7": ["0", "0.25", "0.75", "1"],
};
export function choicesFor(choices: unknown) {
  return Object.hasOwn(palettes, String(choices)) ? palettes[String(choices)] : [];
}

const states = new Set([
  "Baden-Württemberg",
  "Bayern",
  "Berlin",
  "Brandenburg",
  "Bremen",
  "Hamburg",
  "Hessen",
  "Mecklenburg-Vorpommern",
  "Niedersachsen",
  "Nordrhein-Westfalen",
  "Rheinland-Pfalz",
  "Saarland",
  "Sachsen",
  "Sachsen-Anhalt",
  "Schleswig-Holstein",
  "Thüringen",
]);

export type Answers = Record<string, boolean>;
export type Step = Question & { id: string; automatic?: string | number | null; hidden?: boolean };

function automaticStep(
  question: Question & AutomaticCheck,
  facts: Facts,
): {
  value: string | number | null;
  next: string;
  branch: AutomaticBranch;
} {
  const decide = (value: string | number, matches: boolean) => {
    const branch = matches ? "yes" : "no";
    return { value, next: question[branch], branch } as const;
  };
  if (question.fact === "state") {
    const state = facts.state;
    if (!state || !states.has(state)) return { value: null, next: question.missing, branch: "missing" };
    return decide(state, state === question.equals);
  }
  const count = facts.population;
  if (!count || !Number.isSafeInteger(count) || count < 0)
    return { value: null, next: question.missing, branch: "missing" };
  if (count === question.below) return { value: count, next: question.equal, branch: "equal" };
  return decide(count, count < question.below);
}

// Replay from the root on every edit. Only the reachable prefix belongs to this
// draft. Automatic transitions always use current facts, never stored answers.
export function evaluate(tree: Tree, input: Answers, facts: Facts) {
  const path: Step[] = [];
  const answers: Answers = {};
  const visited = new Set<string>();
  let id = tree.start;
  let points = 0;
  let rating: Rating | null = null;
  let review: string | null = null;
  let allowManual = false;
  let exclusion: Exclusion | null = null;
  for (;;) {
    if (visited.has(id)) throw new Error("Cyclic decision tree");
    visited.add(id);
    if (Object.hasOwn(tree.questions, id)) {
      const question = tree.questions[id];
      if (question.fact) {
        const { value, next, branch } = automaticStep(question, facts);
        const { visibleWhen, branchLabels } = question;
        const hidden = Array.isArray(visibleWhen)
          ? !visibleWhen.includes(branch)
          : visibleWhen !== undefined && visibleWhen !== branch;
        const label = branchLabels?.[branch] ?? question.label;
        path.push({ ...question, id, label, automatic: value, hidden });
        id = next;
        continue;
      }
      path.push({ ...question, id });
      const answer = input[id];
      if (typeof answer !== "boolean") break;
      answers[id] = answer;
      if (answer) points += question.points ?? 0;
      id = answer ? question.yes : question.no;
      continue;
    }
    const outcome = tree.outcomes[id];
    if (!outcome) throw new Error("Unknown decision outcome");
    if ("bands" in outcome) {
      const band = outcome.bands.find((candidate) => points >= candidate.min);
      if (!band) throw new Error("Uncovered score");
      id = band.next;
      continue;
    }
    if ("review" in outcome) {
      review = outcome.review;
      allowManual = !!outcome.allowManual;
    } else if ("reason" in outcome) exclusion = outcome;
    else if (Object.hasOwn(colours, outcome.rating)) rating = outcome.rating as Rating;
    else throw new Error("Unknown decision rating");
    break;
  }
  // Drafts keep the full path, including any checks omitted from the numbered dialogue.
  const visiblePath = path.filter((step) => !step.hidden);
  return { answers, path, visiblePath, points, rating, review, allowManual, exclusion };
}
