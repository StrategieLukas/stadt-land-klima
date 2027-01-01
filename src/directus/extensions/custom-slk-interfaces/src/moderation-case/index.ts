import { defineHook } from "@directus/extensions-sdk";
import { InvalidPayloadError } from "@directus/errors";

const decisionFields = ["decision_basis", "decision_scope", "decision_automation", "decision_redress"] as const;

export default defineHook(({ filter }) => {
  filter<Record<string, unknown>>("items.update", async (changes, meta, { database }) => {
    if (meta.collection !== "feedback" || !["finished", "ignored"].includes(String(changes.status))) return changes;
    const keys = meta.keys;
    if (!Array.isArray(keys) || !keys.length) return changes;
    const notices = await database("feedback")
      .whereIn("id", keys)
      .where({ type: "illegal_content" })
      .select(...decisionFields);
    for (const notice of notices) {
      for (const field of decisionFields) {
        const value = Object.hasOwn(changes, field) ? changes[field] : notice[field];
        if (typeof value !== "string" || !value.trim() || value.length > 10_000) {
          throw new InvalidPayloadError({
            reason: "Bitte dokumentiere vor dem Abschluss Begründung, Umfang, automatisierte Mittel und Rechtsbehelfe.",
          });
        }
      }
    }
    return changes;
  });
});
