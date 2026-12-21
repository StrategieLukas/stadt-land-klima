import { z } from "zod";
import { choicesFor, evaluate, treeFor, type Rating } from "./decisionTree";

const fields = z.object({
  applicable: z.boolean(),
  rating: z.enum(["0", "0.25", "0.5", "0.75", "1"]).nullable(),
  status: z.enum(["draft", "published"]),
  is_correction: z.boolean(),
  current_progress: z.string().nullable(),
  source: z.string().nullable(),
  why_not_applicable: z.string().nullable(),
  internal_note: z.string().nullable(),
});
export type Fields = z.infer<typeof fields>;
export type Change = { field: keyof Fields; value: Fields[keyof Fields] };

export function assessment(values: Record<string, unknown>): Fields {
  const text = (value: unknown) => (typeof value === "string" && value !== "" ? value : null);
  return {
    applicable: values.applicable !== false,
    rating: values.rating == null ? null : (String(values.rating) as Rating),
    status: values.status === "published" ? "published" : "draft",
    is_correction: values.is_correction === true,
    current_progress: text(values.current_progress),
    source: text(values.source),
    why_not_applicable: text(values.why_not_applicable),
    internal_note: text(values.internal_note),
  };
}

const draftSchema = z.object({
  version: z.literal(1),
  scope: z.object({
    record: z.string(),
    measure: z.string(),
    tree: z.string().nullable(),
    catalogue: z.string().nullable(),
    treeVersion: z.number().nullable(),
    state: z.string().nullable(),
    population: z.number().nullable().optional(),
    choices: z.string(),
  }),
  base: fields,
  fields,
  path: z.array(z.string()),
  answers: z.record(z.string(), z.union([z.boolean(), z.string(), z.number()])),
});
export type Draft = z.infer<typeof draftSchema>;
export function sameFields(left: Fields, right: Fields) {
  return (Object.keys(left) as (keyof Fields)[]).every((key) => left[key] === right[key]);
}

// A later import or a change to the municipality or tree invalidates the old working copy.
export function readDraft(value: unknown, scope: Draft["scope"], current: Fields) {
  const parsed = draftSchema.safeParse(value);
  if (!parsed.success) return null;
  const draft = parsed.data;
  // Legacy palette drafts identify the exact measure record, but predate
  // its tree. Carry the fields across without inferring any answers.
  if (
    draft.scope.tree === null &&
    draft.scope.catalogue === null &&
    draft.scope.treeVersion === null &&
    scope.tree &&
    draft.path.length === 0 &&
    !Object.keys(draft.answers).length
  ) {
    Object.assign(draft.scope, {
      tree: scope.tree,
      catalogue: scope.catalogue,
      treeVersion: scope.treeVersion,
      population: scope.population,
    });
  }
  if (
    (Object.keys({ ...scope, ...draft.scope }) as (keyof Draft["scope"])[]).some(
      (key) => draft.scope[key] !== scope[key],
    ) ||
    (!sameFields(draft.base, current) && !sameFields(draft.fields, current))
  )
    return null;
  if (draft.fields.rating !== null && !choicesFor(scope.choices).includes(draft.fields.rating)) return null;
  // A malformed or unreachable answer must not restore its associated grade.
  const count = Object.keys(draft.answers).length;
  if (count) {
    const tree = treeFor(scope.tree, scope.catalogue);
    if (!tree || tree.version !== scope.treeVersion) return null;
    const replay = evaluate(tree, draft.answers, scope);
    if (Object.keys(replay.answers).length !== count) return null;
  }
  return draft;
}

// One writer per mounted rating. Coalesce text edits, serialize requests and retain failed edits for retry.
export function draftWriter(
  write: (draft: Draft) => Promise<void>,
  report: (state: "saving" | "saved" | "failed") => void,
) {
  let pending: Draft | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let busy = false;
  async function flush() {
    clearTimeout(timer);
    if (busy || !pending) return;
    busy = true;
    while (pending) {
      const draft: Draft = pending;
      pending = undefined;
      try {
        await write(draft);
      } catch {
        pending ??= draft;
        busy = false;
        report("failed");
        return;
      }
    }
    busy = false;
    report("saved");
  }
  return {
    queue(draft: Draft, immediate: boolean) {
      pending = draft;
      report("saving");
      clearTimeout(timer);
      if (immediate) void flush();
      else timer = setTimeout(flush, 450);
    },
    flush,
  };
}
