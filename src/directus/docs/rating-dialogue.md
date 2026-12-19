# Directus rating dialogue

Open an existing row in **Bewertungen**. The measure title, municipality, catalogue link, guidance and suggested searches share the existing measure interface. The standard Directus fields for progress and sources appear once a rating is selected. An inapplicable measure asks for a reason instead. Internal notes, correction and publication status are in the expandable settings. Private PDF attachments and explicit citations retain their existing workflow.

## Working copies and saving

The form autosaves a shared working copy to `ratings_measures.assessment_draft` through the signed-in editor's existing Directus item API. Wait for the saved indicator before closing the tab. A failed write offers a retry. The ordinary Directus Save action applies the assessment to the existing rating fields and can affect scores and public history. Leaving the form without applying the assessment keeps the autosaved draft.

The JSON holds the record and measure identifiers, tree and version, state, configured choices, original and edited form values, reachable questions and boolean answers. It can contain unpublished text and internal notes. Keep the field out of public DTOs, read-only reviewer permissions, translation jobs and [assessment exports](ratings-measures-import-export.md).

Reopening resumes a matching working copy. A changed record, state, configuration or independently edited assessment invalidates stale input. Writes are serialized within one editor. The pre-write check warns about a changed team draft, but simultaneous requests are not locked. Coordinate changes to the same rating between editors.

## Configuring a measure

[The tree registry](../extensions/custom-slk-interfaces/src/measure-infos/decisionTree.ts) matches the measure code and catalogue name. Unmatched records use the colour choices in the rating row. To add a tree, register a data file alongside [the packaging tax example](../extensions/custom-slk-interfaces/src/measure-infos/packagingTax.json) and supply translation keys in all three languages.

- Start with a question ID. Each question defines a label, yes and no destinations and optional points awarded for yes.
- Every path must terminate at a rating, an editorial review message or a list of thresholds. Order thresholds from highest to lowest, include zero and use ratings supported by the measure.
- Increment the tree version when changing the meaning of answers or outcomes. Add tests for each branch and boundary in [municipalityUx.test.ts](../../../bin/test_suite/src/municipalityUx.test.ts).
- For IWK_11, an unresolved proposal goes to review. Bavaria prefills an exclusion and an editable reason in the UI only. Unknown states receive no automatic assessment.

Ship the rebuilt custom interface and apply the matching schema, policy and translations via the Directus YAML importer together. Existing ratings need no conversion. An old colour alone cannot reconstruct individual answers.
