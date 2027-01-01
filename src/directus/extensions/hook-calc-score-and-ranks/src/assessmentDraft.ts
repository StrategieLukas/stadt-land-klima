import { createError } from "@directus/errors";
import type { ApiExtensionContext, EventContext } from "@directus/types";
import { isDeepStrictEqual } from "node:util";

const Conflict = createError("ASSESSMENT_DRAFT_CONFLICT", "The assessment draft has changed.", 409);

// Directus 11.17 runs batch update filters inside the outer transaction.
// A one-item PATCH by ID starts its transaction after the filter, too late
// for a row lock. Refuse that path for autosaves.
export async function protectAssessmentDraft(
  payload: Record<string, unknown>,
  keys: (string | number)[],
  event: EventContext,
  { services }: Pick<ApiExtensionContext, "services">,
) {
  if (!Object.hasOwn(payload, "assessment_draft")) return;
  const change = payload.assessment_draft;
  // A clear is a write too. Require the exact reviewed copy and the same transaction as autosave.
  const { database, accountability, schema } = event;
  if (
    !accountability?.user ||
    !schema ||
    !database.isTransaction ||
    keys.length !== 1 ||
    change === null ||
    typeof change !== "object" ||
    !("expected" in change) ||
    !("next" in change) ||
    (change.next !== null && (typeof change.next !== "object" || Array.isArray(change.next)))
  )
    throw new Conflict();

  // Filters run before Directus validates the write. Check the caller's
  // field and row access before taking a lock or disclosing a conflict.
  const items = new services.ItemsService("ratings_measures", { knex: database, schema, accountability });
  await items.readOne(keys[0], { fields: ["assessment_draft"] });
  const row = await database("ratings_measures").where({ id: keys[0] }).forUpdate().first("assessment_draft");
  if (
    !row ||
    (!isDeepStrictEqual(row.assessment_draft, change.expected) && !isDeepStrictEqual(row.assessment_draft, change.next))
  )
    throw new Conflict();
  // Persist the draft only. A retry of a committed write is idempotent.
  payload.assessment_draft = change.next;
}
