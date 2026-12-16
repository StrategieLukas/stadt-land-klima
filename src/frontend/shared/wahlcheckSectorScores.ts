import type { CandidateAnswer, ElectionQuestion } from "../types/components/elections";
import { calculateWahlcheckQuestionScore } from "./wahlcheckAnswerOptions";

export function questionSectorKey(question: ElectionQuestion) {
  return question.sectorDetails?.id ?? (question.sector?.trim().toLowerCase() || null);
}

export function calculateWahlcheckSectorScores(
  questions: readonly ElectionQuestion[],
  answers: readonly CandidateAnswer[],
  userAnswers: Readonly<Record<string, unknown>>,
  doubled: ReadonlySet<string>,
) {
  const groups = new Map<string, ElectionQuestion[]>();
  for (const question of questions) {
    const key = questionSectorKey(question);
    if (!key) continue;
    const group = groups.get(key) ?? [];
    group.push(question);
    groups.set(key, group);
  }

  const candidates = new Map<string, Map<string, CandidateAnswer["response"]>>();
  for (const answer of answers) {
    const candidateId = typeof answer.candidate === "object" ? answer.candidate.id : answer.candidate;
    const questionId = typeof answer.question === "object" ? answer.question.id : answer.question;
    const byQuestion = candidates.get(candidateId) ?? new Map<string, CandidateAnswer["response"]>();
    byQuestion.set(questionId, answer.response);
    candidates.set(candidateId, byQuestion);
  }

  return new Map(
    [...candidates].map(([candidateId, candidateAnswers]) => [
      candidateId,
      [...groups].flatMap(([sectorKey, group]) => {
        let score = 0;
        let maxScore = 0;
        for (const { id } of group) {
          const match = calculateWahlcheckQuestionScore(
            userAnswers[id],
            candidateAnswers.get(id),
            doubled.has(id) ? 2 : 1,
          );
          if (!match) continue;
          score += match.points;
          maxScore += match.maxPoints;
        }
        return maxScore > 0 ? [{ sectorKey, score, maxScore, percentage: Math.round((score / maxScore) * 100) }] : [];
      }),
    ]),
  );
}
