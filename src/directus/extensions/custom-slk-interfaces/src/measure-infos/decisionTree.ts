import packagingTax from "./packagingTax.json";

type Question = { label: string; yes: string; no: string; points?: number };
type Outcome = { rating: string } | { review: string } | { bands: { min: number; rating: string }[] };

export type Tree = {
  measure: string;
  catalogue: string;
  version: number;
  exclude?: { state: string; reason: string; law: string; url: string };
  start: string;
  questions: Record<string, Question>;
  outcomes: Record<string, Outcome>;
};

const trees: Tree[] = [packagingTax];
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

export function jurisdiction(tree: Tree | undefined, state: string | null) {
  if (!tree?.exclude) return "allowed";
  if (!state || !states.has(state)) return "unknown";
  return state === tree.exclude.state ? "excluded" : "allowed";
}

export type Answers = Record<string, boolean>;
export type Step = Question & { id: string };
// Replay from the root on every edit. Only the reachable prefix belongs to this draft.
export function evaluate(tree: Tree, input: Answers) {
  const path: Step[] = [];
  const answers: Answers = {};
  let id = tree.start;
  let points = 0;
  let rating: Rating | null = null;
  let review: string | null = null;
  while (Object.hasOwn(tree.questions, id)) {
    if (path.some((step) => step.id === id)) throw new Error("Cyclic decision tree");
    const question = tree.questions[id];
    path.push({ ...question, id });
    const answer = input[id];
    if (typeof answer !== "boolean") return { answers, path, points, rating, review };
    answers[id] = answer;
    if (answer) points += question.points ?? 0;
    id = answer ? question.yes : question.no;
  }
  const outcome = tree.outcomes[id];
  if (!outcome) throw new Error("Unknown decision outcome");
  if ("review" in outcome) review = outcome.review;
  else {
    const value = "rating" in outcome ? outcome.rating : outcome.bands.find((band) => points >= band.min)?.rating;
    if (!value || !Object.hasOwn(colours, value)) throw new Error("Unknown decision rating");
    rating = value as Rating;
  }
  return { answers, path, points, rating, review };
}
