// The v1.0 EN_03 structured assessment. Each terminal is a level from palette 7.
export const practiceQuestions = {
  own: { label: "criteria.en_03.own", yes: 4, no: "promote" },
  promote: { label: "criteria.en_03.promote", yes: "subsidy", no: "link" },
  subsidy: { label: "criteria.en_03.subsidy", yes: 3, no: "link" },
  link: { label: "criteria.en_03.link", yes: 1, no: 0 },
} as const;

export const practiceLevels = [
  { id: 0, label: "measure_rating.choices.red" },
  { id: 1, label: "measure_rating.choices.orange" },
  { id: 3, label: "measure_rating.choices.light_green" },
  { id: 4, label: "measure_rating.choices.green" },
] as const;

export type PracticeQuestion = keyof typeof practiceQuestions;
type Level = (typeof practiceLevels)[number]["id"];
export type PracticeAnswers = Partial<Record<PracticeQuestion, boolean>>;

export function practicePath(answers: PracticeAnswers): { steps: PracticeQuestion[]; rating: Level | null } {
  const steps: PracticeQuestion[] = [];
  let next: PracticeQuestion | Level = "own";
  while (typeof next === "string") {
    steps.push(next);
    const answer: boolean | undefined = answers[next];
    if (answer === undefined) return { steps, rating: null };
    next = practiceQuestions[next][answer ? "yes" : "no"];
  }
  return { steps, rating: next };
}
