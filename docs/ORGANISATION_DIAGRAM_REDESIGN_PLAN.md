# Organisation diagram redesign plan

Let authorised editors create, rename, reorder and archive entries, then define
directional relationships between them in Directus. Publishing a change updates
`/organisation` without a code change or deployment. The public page should make
it clear who reports to whom and who votes for whom, including when a group has
several relationships.

## What exists today

The [organisation page](../src/frontend/pages/organisation/index.vue) fixes the
bubble positions in Vue. Directus supplies team names, contacts, tasks and public
leadership profiles through the
[team endpoint](../src/frontend/server/api/public/organisation-teams.get.ts).
Public member profiles use the existing `slk_team` key list. The
[search source](../src/frontend/server/utils/searchSources.ts) uses the known
team keys to link to `/organisation#team-<key>`. The chart's overlaps and
separator give visual grouping but carry no explicit relationship data.

## Data model

| Record             | Proposed fields and behaviour                                                                                                                                                                                                                      |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Entry              | Extend `organisation_teams` to represent working groups, governing bodies and roles. Keep the existing ID and stable `team_key`. Add entry kind and keep the existing label, order, colour, tasks, contacts, head and deputy where relevant.       |
| Relationship type  | Give each type a stable key, translated forward and reverse labels, a display order and a flag indicating whether it contributes to the hierarchy. Start with `reports_to` and `votes_for`; authorised editors can add further types.              |
| Relationship       | Store a source entry, a type and a target entry using Directus relations. Enforce uniqueness on the source, type and target combination.                                                                                                           |
| Membership         | Add a user-to-entry junction so a new group is assignable as soon as it exists. Carry forward multi-group membership and public-profile opt-in. Leadership continues to use the existing head and deputy fields.                                   |
| Published revision | Store an immutable, validated snapshot of the chart structure and an active revision pointer. Keep personal profile fields and contact data behind their current checked public projections, applying live visibility checks on every public read. |

A `reports_to` edge points from the reporting group to the body receiving the
report. A `votes_for` edge points from the voting body to the entry being voted
for. The detail panel can render the same edge from either end using its
forward or reverse label. Confirm actual relationships and naming with the
organisation before migration. In particular, keep Finance and the Treasurer as
distinct entries and leave their relationship unspecified until it is confirmed.

## Editing and publishing

1. Give authorised editors Directus forms to manage entries, types and
   relationships. The relationship form shows a readable source–verb–target
   sentence before saving. Allow reordering and archiving, with a list of the
   draft relationships affected by archiving an entry.
2. Provide an authenticated preview using the same layout as the public chart.
   Validate unique stable keys, valid endpoints, no self-links or duplicate
   edges, and no cycles among hierarchy-forming types. Allow several reporting
   targets, disconnected entries and cycles among informational types.
3. Publish entries and edges as one revision. Swap the active pointer in the same
   transaction and reject stale publication attempts if another editor has
   already published. A failed validation leaves the active revision in place.
   Support restoring a previous chart revision and refresh the chart and search
   caches through the existing invalidation paths.
4. Declare the Directus schema and narrow editor permissions in YAML. Expose a
   checked public DTO through Nuxt and the private Frontend-Server identity.
   Include only active nodes, edges between active nodes, and opted-in public
   profiles. Authenticate and rate-limit preview and publication endpoints if
   Nuxt provides them. Keep draft access and preview caching private.

## Public presentation

- On wide screens, use a layered diagram built from the hierarchy-forming
  edges. Rank by reporting structure and break ties with the editor's order and
  stable entry key so repeated renders produce consistent positions. Group
  disconnected entries in a labelled section and show informational links when
  their type or an endpoint is selected. Use arrows, line styles and text
  labels to communicate direction and type without depending on colour.
- On narrow screens and for keyboard and screen-reader navigation, provide a
  structured entry list with incoming and outgoing relationship links. Either
  view should reach the same details panel, including contacts, tasks and
  compact member and leadership rows. Keep existing team and member fragments
  and their search destinations usable.
- Try both views with real content and denser sample graphs before choosing a
  layout library. Prioritise legible wrapping labels in German, English and
  Italian, visible focus, light/dark themes, reduced motion and a stable
  selection during content refreshes. Follow the
  [design guidelines](DESIGN_GUIDELINES.md).

## Implementation and rollout

1. Confirm the initial entry kinds, relationship vocabulary, real edges and who
   can publish. Sketch the public chart and authoring flow using the current
   groups plus a sample entry with multiple reporting targets.
2. Add the schema, draft preview and revision publication. Migrate entries
   in place, backfill the membership junction from existing keys, and report
   unmapped keys for review. Keep the legacy member field available through
   cutover. Publish the initial revision only after editors review the preview.
3. Switch `/organisation` and team search to the published records and derive
   membership choices from the CMS. Compare the old and new entry, member and
   detail destinations before retiring the fixed layout, key allowlist and old
   member selector. Keep the prior page and data available through acceptance
   so the application can roll back if cutover fails.
4. Add targeted tests for relationship validation, concurrent publication,
   access control and public DTOs, migration, search fragments and the accessible
   list. Exercise creation, renaming, archiving, preview, publication and restore
   through Directus and verify that each appears correctly on the public page.
   Check long translations, multi-parent entries, disconnected entries and
   opted-out profiles in both themes and at narrow and desktop widths. Update
   the [feature inventory](../FEATURES.md) and run the
   [readiness checks](CHECKS.md).
