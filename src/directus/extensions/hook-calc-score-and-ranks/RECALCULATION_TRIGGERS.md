# Score and rank recalculation triggers

This extension stores one `municipality_scores` row per municipality and measure
catalog version. A score recalculation can therefore target either one
municipality/catalog pair or every municipality in one catalog version. Ranks
are relative, so every score change is followed by a rank update for all
`municipality_scores` rows in the affected catalog version.

## Active triggers

| Event                                                              | Status | Score recalculation scope                                                               | Rank scope                     | Notes                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------ | ------ | --------------------------------------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Directus extension startup                                         | Active | All municipalities, for every catalog version                                           | Every catalog version          | Also creates the initial score rows if the table is empty.                                                                                                                                                                                                                                  |
| Create a published `measure`                                       | Active | All municipalities for the new measure's catalog version                                | That catalog version           | Creates only missing `ratings_measures` rows. Creating a draft measure does not recalculate.                                                                                                                                                                                                |
| Publish an existing `measure`                                      | Active | All municipalities for the measure's catalog version                                    | That catalog version           | Re-enables existing rating rows and creates missing ones without duplicating them.                                                                                                                                                                                                          |
| Change any field of a currently or previously published `measure`  | Active | All municipalities for every affected catalog version                                   | Every affected catalog version | This includes weight and sector changes. If the same update moves a published measure between catalog versions, both the catalog version captured before the update and the newly assigned version are recalculated. Changes to a measure which was and remains a draft do not recalculate. |
| Unpublish a published `measure`                                    | Active | All municipalities for the catalog version ID captured before the update                | That catalog version           | The ID normally remains unchanged. Capturing it before the update also covers an update that moves and unpublishes the measure at the same time. Both `draft` and `archived` transitions are covered.                                                                                       |
| Delete a published `measure`                                       | Active | All municipalities for the catalog version ID captured before deletion                  | That catalog version           | The version itself does not change during deletion; it must be captured because the measure row is unavailable afterward.                                                                                                                                                                   |
| Create a `ratings_measures` row                                    | Active | The affected municipality/catalog pair; every distinct pair in a bulk create is handled | Each affected catalog version  | Normally used by setup/import paths. Measure publication creates rows silently and performs one catalog-wide recalculation instead.                                                                                                                                                         |
| Change `rating`, `applicable`, or `approved` on `ratings_measures` | Active | The affected municipality/catalog pair; every distinct pair in a bulk update is handled | Each affected catalog version  | Rank updates remain catalog-wide because one municipality's new score can change every published municipality's rank.                                                                                                                                                                       |
| Change `published` on `municipality_scores`                        | Active | No score recalculation                                                                  | The affected catalog version   | Also synchronizes the parent municipality's published/draft status.                                                                                                                                                                                                                         |

Deleting a rating recalculates its previous scope. Status, publication and approval changes also trigger recalculation.

Catalog-wide recalculation also resets totals and every known sector score to
zero when no published measures remain, or when the final published measure of
a sector is removed.

## Public assessment history

The rating update filter compares rating, applicability, progress, source and
the reason for non-applicability before stamping an edit. Technical updates and
internal notes do not move the date. Clearing a rating or marking it inapplicable
breaks the comparison even if the score temporarily becomes incomplete.
Changes to progress, source and public explanations also trigger history
comparison without changing the scoring formula.

Record only complete published assessments of published municipalities in
visible catalogues. Compare each measure with the previous public snapshot for
the same score. Each measure keeps its edit date when several changes are
published together. Keep the baseline private and never infer transitions from old
totals. The five-minute initialization pass fills a missing private baseline
only if it matches the previously recorded fingerprint. An editor can mark a
rating change as a correction to exclude it from the measure feed. A correction
still updates the baseline, the assessment date and the actual total. Rating
updates without the flag clear it. An unchanged republication keeps the latest
known assessment date.

## Removed or intentionally non-triggering paths

| Event/path                                                               | Current treatment                         | Reason                                                                                                                                                                                   |
| ------------------------------------------------------------------------ | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unpublishedMeasure` Directus flow                                       | Removed                                   | It copied `measure_published: false` to every rating row. The measure hook now owns the single catalog-wide recalculation, so the flow was redundant and caused unnecessary bulk writes. |
| `ratings_measures.measure_published`                                     | Compatibility field, potentially obsolete | Score queries also verify the related measure's live `status`. Active false values are restored when a measure is republished, but changing the flag alone does not trigger scoring.     |
| Non-scoring `ratings_measures` fields such as internal notes and choices | No recalculation                          | The score formula does not read these fields.                                                                                                                                            |
| Create, change, or delete a measure which was and remains unpublished    | No recalculation                          | Unpublished measures are excluded from every score formula.                                                                                                                              |
