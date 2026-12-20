import { choicesFor, colours, evaluate, type Answers, type Tree } from "./assessmentTree";
import energyAdvice from "./energyAdvice.json";
import { ratingIndex } from "./ratingIcons";

// The Studio dialogue and public exercise use the same tree and palette.
// Only the exercise evidence and feedback live in the public component.
export const practiceTree = energyAdvice satisfies Tree;
export const practicePalette = "7";
export const practiceLevels = (choicesFor(practicePalette) ?? []).map((rating) => ({
  id: ratingIndex(rating)!,
  label: `measure_rating.choices.${colours[rating]}` as const,
}));

export type PracticeQuestion = keyof typeof practiceTree.questions;
export type PracticeAnswers = Answers;

export function practicePath(answers: PracticeAnswers) {
  const { visiblePath, rating } = evaluate(practiceTree, answers, { state: null });
  return { steps: visiblePath.map(({ id }) => id as PracticeQuestion), rating: ratingIndex(rating) };
}
