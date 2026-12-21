import type { PublicationEventContext } from "./publication.ts";
import { createHash } from "node:crypto";
import type { ApiExtensionContext, SchemaOverview, Filter } from "@directus/types";

type Context = Pick<ApiExtensionContext, "services" | "getSchema">;
type Score = {
  id: string;
  published: boolean;
  percentage_rated: string | number | null;
  score_total: string | number | null;
  date_updated: string | null;
  date_created: string | null;
  municipality: { status: string; localteam_id: string | null };
  catalog_version: { id: string; hidden: boolean };
};
type Snapshot = Record<
  string,
  { rating: number | null; content: string; cleared: string | null; row: string; edited: string | null }
>;
type Change = { measure: string; before: number; after: number; at: string };
type Entry = {
  assessment_snapshot: Snapshot | null;
  measure_changes: Change[] | null;
  assessed_at: string | null;
  id: string;
  source_hash: string;
  score_total: number | string;
  score: string;
  kind: string;
  occurred_at: string;
  previous_total: number | string | null;
  event_key: string;
};
type Rating = {
  id: string;
  rating: number | string | null;
  applicable: boolean | null;
  is_correction?: boolean | null;
  assessment_edited_at?: string | null;
  rating_cleared_at?: string | null;
  current_progress: string | null;
  source: string | null;
  why_not_applicable: string | null;
  date_updated: string | null;
  date_created: string | null;
  measure_id: { id: string; weight: number | string | null };
};
const accountability = { admin: true, role: null, roles: [], user: null, app: false, ip: null };
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

const assessedFields = ["rating", "applicable", "source", "current_progress", "why_not_applicable"] as const;

/** Keep the real edit time through draft review and later administrative writes.
 * A cleared value breaks the series even when incompleteness prevents a public snapshot. */
export async function markAssessmentEdit(
  payload: Record<string, unknown>,
  keys: (string | number)[],
  event: PublicationEventContext | undefined,
  context: Context,
) {
  delete payload.assessment_edited_at;
  delete payload.rating_cleared_at;
  const fields = assessedFields.filter((field) => Object.hasOwn(payload, field));
  if (!fields.length) return;
  const schema = await context.getSchema();
  if (
    !schema.collections.ratings_measures?.fields.assessment_edited_at ||
    !schema.collections.ratings_measures.fields.rating_cleared_at
  )
    return;
  if (Object.hasOwn(payload, "rating")) payload.is_correction = payload.is_correction === true;
  const time = new Date().toISOString();
  if (payload.rating === null || payload.applicable === false) payload.rating_cleared_at = time;
  if (!keys.length) {
    if (fields.some((field) => payload[field] != null && (field !== "applicable" || payload[field] === false)))
      payload.assessment_edited_at = time;
    return;
  }
  const service = new context.services.ItemsService<Rating>("ratings_measures", {
    schema,
    accountability,
    ...(event?.database ? { knex: event.database } : {}),
  });
  const rows = await service.readByQuery({ fields, filter: { id: { _in: keys } }, limit: -1 });
  // A bulk update has one payload. Do not stamp unchanged records in a mixed batch.
  if (
    rows.length &&
    rows.every((row) =>
      fields.some((field) => {
        const value = payload[field];
        if (field === "rating" && value != null && row.rating != null) return Number(value) !== Number(row.rating);
        return value !== row[field];
      }),
    )
  )
    payload.assessment_edited_at = time;
}

export function historyFingerprint(score: Pick<Score, "score_total">, ratings: Rating[]): string {
  return hash([
    Number(score.score_total),
    ratings
      .map(
        ({
          date_updated: _updated,
          date_created: _created,
          is_correction: _correction,
          assessment_edited_at: _edited,
          rating_cleared_at: _cleared,
          ...rating
        }) => ({
          ...rating,
          rating: rating.rating === null ? null : Number(rating.rating),
          measure_id: { ...rating.measure_id, weight: Number(rating.measure_id.weight) },
        }),
      )
      .sort((a, b) => a.id.localeCompare(b.id)),
  ]);
}

// Compare only public assessment content. Weight changes can change a score without
// a team editing anything. Keep text and sources out of stored history.
function assessmentDelta(previous: Snapshot | null | undefined, ratings: Rating[]) {
  const snapshot: Snapshot = Object.create(null) as Snapshot;
  const changes: Change[] = [];
  let latest = 0;
  for (const row of ratings) {
    const id = row.measure_id.id;
    const value = row.applicable === false || row.rating == null ? null : Number(row.rating);
    const rating = value !== null && Number.isFinite(value) && value >= 0 && value <= 1 ? value : null;
    const content = hash([rating, row.applicable, row.current_progress, row.source, row.why_not_applicable]);
    const cleared = row.rating_cleared_at ?? null;
    const edited = row.assessment_edited_at ?? null;
    snapshot[id] = { rating, content, cleared, row: row.id, edited };
    const prior = previous?.[id];
    if (!prior) {
      latest = Math.max(latest, Date.parse(row.assessment_edited_at || "") || 0);
      continue;
    }
    if (prior.content === content) continue;
    // A mixed bulk edit has no per-row stamp. Only fall back after confirming
    // an actual change in this measure's published content.
    const changedAt = Date.parse((edited && edited !== prior.edited ? edited : row.date_updated) || "");
    if (!Number.isFinite(changedAt)) continue;
    latest = Math.max(latest, changedAt);
    if (
      prior.row === row.id &&
      prior.cleared === cleared &&
      !row.is_correction &&
      prior.rating !== null &&
      rating !== null &&
      prior.rating !== rating
    )
      changes.push({ measure: id, before: prior.rating, after: rating, at: new Date(changedAt).toISOString() });
  }
  return { snapshot, changes, assessedAt: latest ? new Date(latest).toISOString() : null };
}

/** Append immutable public events and maintain the private comparison baseline.
 * Drafts and metadata-only changes never create events. */
export async function recordRatingHistory(
  context: Context,
  filter: Filter = {},
  mode: "initial" | "startup" | "update" | "published" = "update",
): Promise<void> {
  const schema: SchemaOverview = await context.getSchema();
  const seeding = mode === "startup" || mode === "initial";
  // During the first deployment, the importer creates the collection after startup.
  const collection = schema.collections?.municipality_rating_updates;
  if (
    !collection ||
    (collection.fields &&
      (!collection.fields.assessment_snapshot ||
        !collection.fields.measure_changes ||
        !collection.fields.assessed_at ||
        !schema.collections.ratings_measures?.fields.is_correction ||
        !schema.collections.ratings_measures.fields.assessment_edited_at ||
        !schema.collections.ratings_measures.fields.rating_cleared_at))
  )
    return;
  const options = { schema, accountability };
  const scores = new context.services.ItemsService<Score>("municipality_scores", options);
  const history = new context.services.ItemsService<Entry>("municipality_rating_updates", options);
  const ratingsService = new context.services.ItemsService<Rating>("ratings_measures", options);
  let offset = 0;
  while (true) {
    const batch: Score[] = await scores.readByQuery({
      filter: {
        _and: [
          filter,
          {
            published: { _eq: true },
            percentage_rated: { _gte: 100 },
            municipality: { status: { _eq: "published" } },
            catalog_version: { hidden: { _eq: false } },
          },
        ],
      },
      fields: [
        "id",
        "published",
        "percentage_rated",
        "score_total",
        "date_updated",
        "date_created",
        "municipality.status",
        "municipality.localteam_id",
        "catalog_version.id",
        "catalog_version.hidden",
      ],
      sort: ["id"],
      limit: 100,
      offset,
    });
    for (const score of batch) {
      if (
        !score.published ||
        Number(score.percentage_rated) < 100 ||
        score.municipality?.status !== "published" ||
        score.catalog_version?.hidden !== false ||
        !score.municipality.localteam_id
      )
        continue;
      const [previous]: Entry[] = await history.readByQuery({
        filter: { score: { _eq: score.id } },
        fields: ["id", "source_hash", "score_total", "assessment_snapshot"],
        sort: ["-occurred_at", "-id"],
        limit: 1,
      });
      // Only startup revisits existing baselines. Keep the five-minute seed pass cheap.
      if (mode === "initial" && previous?.assessment_snapshot) continue;
      const ratings: Rating[] = await ratingsService.readByQuery({
        filter: {
          localteam_id: { _eq: score.municipality.localteam_id },
          approved: { _eq: true },
          status: { _eq: "published" },
          measure_published: { _eq: true },
          _and: [
            { measure_id: { status: { _eq: "published" } } },
            { measure_id: { catalog_version: { _eq: score.catalog_version.id } } },
          ],
        },
        fields: [
          "id",
          "rating",
          "applicable",
          "is_correction",
          "assessment_edited_at",
          "rating_cleared_at",
          "current_progress",
          "source",
          "why_not_applicable",
          "date_updated",
          "date_created",
          "measure_id.id",
          "measure_id.weight",
        ],
        sort: ["id"],
        limit: -1,
      });
      const fingerprint = historyFingerprint(score, ratings);
      const { snapshot, changes, assessedAt } = assessmentDelta(previous?.assessment_snapshot, ratings);
      if (previous?.source_hash === fingerprint && mode !== "published") {
        // Clearing an assessment can hide an incomplete score. Restoring identical
        // content must acknowledge that reset before comparing the next real edit.
        // Leave the public event, dates and content fingerprint untouched.
        const baseline = previous.assessment_snapshot;
        if (!baseline || Object.entries(snapshot).some(([id, value]) => value.cleared !== baseline[id]?.cleared))
          await history.updateOne(previous.id, { assessment_snapshot: snapshot }, { emitEvents: false });
        continue;
      }
      // Never reconstruct past values or dates from a different current assessment.
      if (previous && seeding) continue;
      const latestRating = Math.max(
        0,
        ...ratings.map((rating) => Date.parse(rating.date_updated || rating.date_created || "") || 0),
      );
      const initialDate = latestRating || Date.parse(score.date_updated || score.date_created || "") || Date.now();
      const kind = seeding ? "initial" : mode === "published" || !previous ? "published" : "update";
      const eventKey = hash([
        score.id,
        fingerprint,
        latestRating,
        kind,
        mode === "published" ? score.date_updated : (previous?.id ?? null),
      ]);
      // Unique event_key makes concurrent deliveries and startup retries idempotent.
      const [duplicate] = await history.readByQuery({
        filter: { event_key: { _eq: eventKey } },
        fields: ["id"],
        limit: 1,
      });
      if (duplicate) continue;
      try {
        await history.createOne(
          {
            score: score.id,
            assessment_snapshot: snapshot,
            measure_changes: changes.length ? changes : null,
            assessed_at: assessedAt,
            kind,
            occurred_at: new Date(seeding ? initialDate : Date.now()).toISOString(),
            score_total: Number(score.score_total),
            previous_total: kind === "initial" ? null : (previous?.score_total ?? null),
            source_hash: fingerprint,
            event_key: eventKey,
          },
          { emitEvents: false },
        );
      } catch (error) {
        // Only suppress a duplicate that another worker actually persisted.
        const [persisted] = await history.readByQuery({
          filter: { event_key: { _eq: eventKey } },
          fields: ["id"],
          limit: 1,
        });
        if (!persisted) throw error;
      }
    }
    if (batch.length < 100) break;
    offset += batch.length;
  }
}
