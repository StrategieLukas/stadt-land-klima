# Directus rating dialogue

Open an existing row in **Bewertungen**. The measure title, municipality, catalogue link, guidance and suggested searches share the existing measure interface. The standard Directus fields for progress and sources appear once a rating is selected. An inapplicable measure asks for a reason instead. Internal notes, correction and publication status are in the expandable settings. Private PDF attachments and explicit citations retain their existing workflow.

## Working copies and saving

The form autosaves a shared working copy to `ratings_measures.assessment_draft` through the signed-in editor's existing Directus item API. Wait for the saved indicator before closing the tab. A failed write offers a retry. The ordinary Directus Save action applies the assessment to the existing rating fields and can affect scores and public history. Leaving the form without applying the assessment keeps the autosaved draft.

The JSON holds the record and measure identifiers, tree and version, state, population where relevant, configured choices, original and edited form values, reachable questions and their answers (booleans, category identifiers or numbers). It can contain unpublished text and internal notes. Keep the field out of public DTOs, read-only reviewer permissions, translation jobs and [assessment exports](ratings-measures-import-export.md).

Before migrating a catalogue, review working copies on both source and destination ratings. Apply any outstanding changes in Directus, retain any needed answer history, then have an authorized editor clear the reviewed `assessment_draft` with the same single-row batch PATCH to `/items/ratings_measures` as autosave. Send `[{ id, assessment_draft: { expected: reviewedCopy, next: null } }]`. A bare null is refused. On HTTP 409, review the new copy before clearing it. Migration stops on any remaining working copy, including one retained after Save.

Reopening resumes a matching working copy. An incompatible copy stays read-only until it has been reviewed and cleared. The Studio sends one draft in a Directus batch update. The rating hook checks access, locks the row in that transaction and compares the stored draft with the editor’s last copy. A competing edit returns a conflict. Use the read-only local copy to select and copy unsaved input before reloading. Refresh old Studio sessions when deploying the batch write protocol. Repeating an identical committed write is safe. The lock protects draft autosaves only. Coordinate ordinary saves of the published assessment separately.

## Catalogue coverage

The [v1.0 catalogue](https://staging.stadt-land-klima.de/measures?v=v1.0) reviewed on 19 December 2026 has 37 published measures. The editor uses [one dialogue](../extensions/custom-slk-interfaces/src/measure-infos/RatingDialogue.vue) and [one evaluator](../extensions/custom-slk-interfaces/src/measure-infos/decisionTree.ts). Both the measure code and catalogue name must match. Beta, unknown versions and unconfigured measures use the existing row's colour choices.

| Sector                                                                                                    | Guided measures                                                                                                   | Direct colour selection                                               |
| --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| [Energy](../extensions/custom-slk-interfaces/src/measure-infos/trees/energy.json)                         | EN_02, [EN_03](../../frontend/shared/energyAdvice.json), EN_05, EN_06, EN_07, EN_09, EN_10, EN_11, EN_13          | EN_01 ground-mounted solar capacity                                   |
| [Buildings and heat](../extensions/custom-slk-interfaces/src/measure-infos/trees/buildings.json)          | GW_02, GW_03, GW_04, GW_05                                                                                        |                                                                       |
| [Industry](../extensions/custom-slk-interfaces/src/measure-infos/trees/industry.json)                     | IWK_03, IWK_05, IWK_08, IWK_10, [IWK_11](../extensions/custom-slk-interfaces/src/measure-infos/packagingTax.json) |                                                                       |
| [Administration](../extensions/custom-slk-interfaces/src/measure-infos/trees/administration.json)         | KV_02, KV_03, KV_07, KV_08, KV_09, KV_10, KV_11                                                                   |                                                                       |
| [Agriculture and nutrition](../extensions/custom-slk-interfaces/src/measure-infos/trees/agriculture.json) | LNE_02, LNE_05, LNE_08                                                                                            |                                                                       |
| [Transport](../extensions/custom-slk-interfaces/src/measure-infos/trees/transport.json)                   | VK_03, VK_04, VK_06, VK_08, VK_20                                                                                 | VK_01 charging, VK_05 public transport score, VK_16 cycle route ratio |

The public practice exercise and the Studio dialogue read the same EN_03 JSON and
use the same [evaluator and rating palettes](../../frontend/shared/assessmentTree.ts).
Practice uses the published catalogue details and example evidence. Answers stay
in the browser. When changing this tree, check the practice hints and example
against the revised criteria.

The four direct selections each classify a single statistic or ratio. EN_02 also checks off-site wind investments. EN_11 asks whether the EEG component must be excluded before comparing the adjusted share. Editors still verify the source data and perform these calculations.

## Category and numeric answers

For EN_09, select one of four membership combinations. Gas only gives red, renewables only gives dark green, and both or neither give orange.

For EN_07, answer the monitoring question first. Without published monitoring the result is red. Otherwise enter the percentage of properties using qualifying green electricity. Enter just the number, with a decimal point or comma if needed. From 33% the result is orange, from 70% light green and at 100% dark green. A share below 33%, including zero, still requires manual review. An invalid number leaves the question open and preserves the last valid value in the working copy. Clearing the number deliberately removes the answer.

Both trees now use version 2. Finish any pending version 1 drafts for these two measures before rollout. Their boolean answers cannot resume under the new questions. Saved ratings are unaffected.

## Editorial decisions and exceptions

- For overlapping levels, use the highest fully evidenced level. For example, GW_04 with a 5% rate but no published five-year plan meets light green. In EN_06, misleading climate claims take precedence over other gas marketing. In EN_09, membership in both associations explicitly scores orange.
- Missing criteria can lead to review with the row's manual palette and a request for justification. Examples include active balcony solar funding meeting neither quality check, free bicycle parking with incomplete amenities and car sharing with fewer than two checks and no support decision or promotion. Do not equate missing evidence with a negative answer.
- The repair café and staffing texts overlap at exactly 50,000 and 20,000 people respectively. These cases request review. For a known population the automatic step explains the applicable rule. With no valid population the editor sees the manual question once. Joint repair cafés use the combined population supplied by the editor and skip the individual municipality check. A qualifying senior climate department earns dark green regardless of population.
- GW_02 with no district heating network prefills inapplicability. Changing the answer removes an unchanged generated reason.
- For IWK_11 the requested Bavarian exclusion prefills **not applicable** with a reason and a [legal reference](https://www.gesetze-bayern.de/Content/Document/BayKAG-3). The v1.0 verification note and decision tree both exclude Bavarian municipalities from this measure’s score denominator. The importer replaces only the former red instruction. Existing assessments remain unchanged. An unknown state or a proposal without a resolution leaves the assessment open. This rule runs only in the editor.

## Maintaining the trees

1. Add the measure to its sector JSON. Set `catalogue`, `measure`, `version` and the starting question ID in `start`. Add translated labels to the Directus YAML for German, English and Italian. Regenerate the shared translation keys.
2. Each question has a translated `label`. Choose one of the following formats.
   - For a binary question, set `yes` and `no` destinations. Optional `points` count once for yes.
   - For a single selection, set `options` to an array of at least two entries. Each needs a unique stable string `value`, a translated `label` and a `next` destination. See EN_09 in [energy.json](../extensions/custom-slk-interfaces/src/measure-infos/trees/energy.json).
   - For numeric input, set `number` to an object with an `otherwise` destination. Optional `min` and `max` bounds are inclusive and independent. Omit both to allow any finite decimal. Optional `bands` contain descending `min` thresholds and `next` destinations. The first matching threshold wins. Values below all thresholds follow `otherwise`. State the unit in the question. See EN_07 in the same file.
   - An automatic state question tests `equals`. Population questions use `below` and a separate `equal` destination. Both specify a `missing` branch alongside `yes` and `no`. The current municipality supplies these facts on every replay.
   - Automatic steps are visible by default. `visibleWhen` accepts a single branch or an array of branches. IWK_11 uses `"yes"`. IWK_10 and KV_08 use `["yes", "no", "equal"]` to skip the automatic row on `missing`. Review and exclusion messages still appear independently.
   - Use `branchLabels` to explain the applicable rule for each branch. The default `label` covers any branch without an override. The editor uses the actual branch even if multiple branches lead to the same destination.
   - The editor numbers visible questions consecutively. Autosave retains every evaluated step. For IWK_11, only Bavarian municipalities see the state check. Elsewhere the adoption question appears first. No tree version change is needed for display-only changes.
3. Outcomes specify a rating, an exclusion reason, a review message with optional manual selection, or descending score bands ending in zero. Each band routes to another node. Keep every path finite. Cover each level, exception and threshold in [municipalityUx.test.ts](../../../bin/test_suite/src/municipalityUx.test.ts).
4. Bump the tree version for changes to the meaning of recorded answers or results. The existing packaging tax answers retain their original meaning. The automatic state check replays before them. Future catalogue text changes require explicit review of these bundled rules.

Ship the rebuilt custom interface and apply the matching schema, policy and translations via the Directus YAML importer together. Existing ratings need no conversion. Opening an existing assessment preserves its grade, applicability, status and text. A prior manual working copy for the same record can resume without inferred answers. A conflicting automatic exclusion needs explicit acceptance. A new partial interview keeps the saved grade until it reaches another result or the editor resets the assessment.
