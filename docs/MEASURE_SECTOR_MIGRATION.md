# Measure sector migration

## Regression cases

| Case                                                                                                                                  | Expected result                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The same measure code appears in beta and v1.0, with different sector assignments                                                     | Match each row by its stored sector. Ratings remain linked to the exact measure version. Moving a measure later changes only its own catalogue's sector breakdown.                           |
| Applicable scores of 0, 0.5 and 1, unequal weights, an unrated measure, an explicitly inapplicable measure, and a zero-weight measure | Preserve total, points, maximum, completion and the weighted score for each existing sector. Count completion once per measure and preserve the existing treatment of duplicate rating rows. |
| Missing sector with a valid rating, or a catalogue with no named sectors                                                              | Keep the rating in the overall calculation and detail tables. Render no named sector for it. PDF and charts handle an empty sector set.                                                      |
| Existing scores include null, zero, and five-place decimals                                                                           | Copy the stored values exactly. Preserve scores, ranks, timestamps, publication and rating rows.                                                                                             |
| A question has a template override, a linked measure, or neither                                                                      | Preserve historical question groups. New questions use the template's current override or the exact selected measure version. A missing group does not affect the overall Wahlcheck score.   |
| A catalogue uses two legacy sectors and one newly created sector                                                                      | Only those three sectors appear in charts and filtering. Labels, scores, artwork and click targets refer to the same records. Legacy slug URLs and stored Vega projections keep working.     |
| Re-run import after editing a seed or clearing a migrated assignment                                                                  | Preserve the edit. The migration is recorded atomically and an unmapped legacy value aborts before references or scores change.                                                              |

Project submissions and external data products use independent taxonomies. Existing project tags and external API values retain their own contracts.

## Application paths reviewed

| Area                                   | Source and behavior                                                                                                                                                                                                                                                                            |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Directus catalogue and Studio          | `measures.sector_id` belongs to the individual catalogue row. `sectors` is global and has Directus versioning disabled. Studio editors can choose shared entries, and administrator-managed SVG assets keep the existing square format.                                                        |
| Wahlcheck                              | Template overrides and published questions reference the same collection. Generated questions capture the selected measure row's sector at generation time. The results panel groups by sector ID and uses the existing per-question calculation and tie-break.                                |
| Municipality assessment and statistics | The rating hook stores sector results by ID. Charts use sectors assigned to published measures in the selected version. The detailed cards and treemap preserve otherwise visible ratings when the sector is missing. Rankings and publication continue to use total and completion values.    |
| PDF and social previews                | Both PDF paths project sectors from the report's selected catalogue. Missing icons leave an empty icon cell, missing scores display as zero, and unassigned ratings appear in the detail table. Social cards show all assigned sectors and request icons only for up to twelve.                |
| Discovery and links                    | Catalogue filters and legacy sector redirects resolve CMS slugs. Search icons and news catalogue thumbnails come from CMS assets. Statistics links carry the selected catalogue. The sitemap continues to list canonical measure URLs and excludes the legacy redirects and filtered variants. |
| Compatibility                          | Existing Directus and Nuxt ratings reads, CSV exports, stored Vega fields and Meilisearch documents keep slug metadata. Existing six decimal columns remain available as compatibility outputs. The projects taxonomy and external data-product sectors use separate data contracts.           |

## Applying the migration

Use the standard YAML import with the updated Directus image and a verified pre-import database and uploads backup. `src/directus/cli/import-all.sh` applies the schema before invoking `migrateMeasureSectors.ts`. On an empty schema this seeds the same six sectors and twelve SVG variants. On populated schemas it locks the affected tables during the backfill, copies stored decimal scores to the UUID-keyed JSON field, and installs the compatibility projection in the same transaction. The old sector columns retain their values during the migration. Null assignments remain null. The historical aliases in `bin/migrations/sector-key-name.sql` resolve to their current sector. An unknown value aborts the data transaction with the collection and count so it can be investigated.

During startup, score calculation defers a catalogue if a published measure still has a legacy sector slug without a sector ID. The import needs the stored decimal scores intact. Measures with both fields empty remain valid and contribute to the total as usual.

If a development restore already has empty `sector_scores` after migration, verify the measure assignments, then run `./bin/slk stack restart --env development directus`. The startup hook recalculates the scores from the ratings. Check the sector values in the public municipality response and the colored chart slices. A repeated import preserves previously migrated data.

Use a development or restored database to rehearse the import. The focused PostgreSQL test creates and removes an isolated schema and a temporary asset directory. Run it from the repository root with `SLK_SECTOR_TEST_DATABASE_URL` set to a disposable database and `npm --prefix src/directus/cli run test:integration`. The maintained unit gate also covers weighted scores, Wahlcheck parity, version-specific sector lists and the SVG check.

## Rehearsing a change from six to eight sectors

This example helps evaluate [the proposed adaptation catalogue](https://github.com/StrategieLukas/stadt-land-klima/issues/554). It assumes one assessment with a single completion rule and rank. Independent publication dates or rankings would require a separate decision about catalogue families and version selection.

### Check the score before changing a published version

Use a distinct measure ID and sector ID for each row in [the score calculation](../src/directus/extensions/hook-calc-score-and-ranks/src/calculateScores.ts). Give the first six measures weight 1 and applicable ratings of 1. In a separate catalogue version add two measures with weight 1 each. These are the observed results from calling `calculateMunicipalityScores` in memory.

| Inputs                                                   | Completion | Calculated total |
| -------------------------------------------------------- | ---------: | ---------------: |
| Historical six measures                                  |       100% |             100% |
| Eight measures with both additions unanswered            |        75% |             100% |
| Both additions rated 0.5                                 |       100% |            87.5% |
| Both additions explicitly inapplicable with null ratings |       100% |             100% |
| Both additions rated 0.5 with weight 2 each              |       100% |              80% |

The total uses the weights of applicable ratings. Completion counts answered measures, including explicitly inapplicable answers. A 100% total can still fail the [publication check](../src/frontend/shared/municipality-score-publishing.ts). Adding the two measures directly to the historical catalogue could take its assessments out of the public ranking.

### Check label size as well as sector count

The [polar ring](../src/frontend/utils/polarRing.ts), [report input](../src/directus/extensions/endpoint-pdf-service/src/polarChart.ts) and [social preview](../src/frontend/server/utils/sectorPreview.ts) retained all eight sectors in the rehearsal. The [six-sector layout](DESIGN_GUIDELINES.md#catalogue-sectors) has staggered positions. Eight sectors use their slice midpoints. Keep the same radius scale across sectors being compared. At equal angles, increasing one radius by 20% increases its area by 44% at the same score.

The table reports the smallest nominal font size in the 1200 × 630 social image before any thumbnail scaling. The extra labels are examples only.

| Locale  | Added labels                                | Six sectors | Eight sectors |
| ------- | ------------------------------------------- | ----------: | ------------: |
| German  | Hitzeschutz / Wasser & Stadtgrün            |     20.0 px |       14.0 px |
| English | Heat protection / Water and urban greenery  |     15.2 px |       14.1 px |
| Italian | Protezione dal caldo / Acqua e verde urbano |     16.8 px |       15.0 px |

To reproduce the layout measurement at `9abab5c3`, use the six `measure_sectors.*.title` translations in energy, transport, agriculture, industry, buildings and management order. Append the two sample labels for each locale. Supply an icon for every entry. Use the bundled fonts with system fonts disabled and [the social image measurement function](../src/frontend/server/utils/socialArtwork.ts). For each returned ring slot, multiply 12 by the slot scale and the SVG scale of 1.66875. Compare the minimum across the six and eight entries.

Before accepting actual artwork, inspect the final translated titles and icons at mobile and desktop sizes in both themes. Check label alignment with click targets, a small social thumbnail and both printed PDF charts. Slot counts and font measurements alone cannot establish readability.
