# Search coverage audit

Public Nuxt landing pages, published jobs, tools, event series, tours and stops, eligible Wahlcheck entries and CMS teams have dedicated search documents. Municipality lookup uses separate search providers. Private workflows and CMS infrastructure stay outside the index.

## Directus collections

The development metadata inventory on 18 December 2026 contains **96 collections**, including all 67 repository-managed collections (60 tables and 7 navigation folders) and 29 system collections. There are no extra or missing managed collection names relative to `src/directus/schema/collections`. Development Meilisearch contains one index, `site_content`; no separate local collection indexes exist.

“Indexed” describes an explicit projected subset, never all collection fields. “Public gap” identifies content displayed publicly that is not yet searchable as its own record. Relation/configuration/private rows do not need independent documents.

| Managed collection                    | Inclusion                 | Reason or coverage                                                                                                                                                                                     |
| ------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `admin_tools`                         | Folder                    | Directus navigation group without a database table; no documents to index.                                                                                                                             |
| `agreement_versions`                  | Private workflow          | Agreement version tracking, not published site content.                                                                                                                                                |
| `answers`                             | Excluded raw records      | Election responses are contextual content, not independent destinations. Any future inclusion must follow public election and candidate eligibility and explicitly project safe fields.                |
| `articles`                            | Indexed                   | 35 article documents; published title, subtitle, abstract and article text → `/projects/:slug`.                                                                                                        |
| `articles_articles`                   | Relation or media         | Related project links. Not a standalone search destination.                                                                                                                                            |
| `articles_external_projects`          | Relation or media         | Links to external projects. Not a standalone search destination.                                                                                                                                       |
| `articles_measures`                   | Relation or media         | Project/measure associations. Not a standalone search destination.                                                                                                                                     |
| `blocks`                              | Indexed                   | 19 documents (1 page block, 18 news blocks); supported text bundles on published page/news parents only. Structural/unsupported bundles and other owners are excluded.                                 |
| `blokkli`                             | Folder                    | Directus navigation group without a database table; no documents to index.                                                                                                                             |
| `candidate`                           | Excluded raw records      | Public Wahlcheck exposes a checked subset for eligible elections. Raw candidate records include access-token workflow data and must not be indexed wholesale.                                          |
| `climate_tools`                       | Indexed                   | Published title, category, vendor and description link to the tool on `/tools`.                                                                                                                        |
| `content_translation_jobs`            | Private                   | Prepared translations/outbox and worker state; never index raw records.                                                                                                                                |
| `content_translation_memory`          | Private                   | Translation memory can contain unpublished source/draft text; never index raw records.                                                                                                                 |
| `content_translation_requests`        | Private                   | Translation requests and usage controls; never index raw records.                                                                                                                                      |
| `content_translation_usage`           | Private                   | Provider usage accounting; no public content.                                                                                                                                                          |
| `data_page_config`                    | Configuration             | Public data-page visibility/configuration is not content search. Data products and geographic records come from Stadt Land Zahl, not this collection.                                                  |
| `edit_states`                         | Private                   | Editor state and draft mutations must remain outside public search.                                                                                                                                    |
| `editors`                             | Private                   | Editor assignments/administration; no public content document.                                                                                                                                         |
| `election`                            | Folder                    | Directus navigation group without a database table; no documents to index.                                                                                                                             |
| `elections`                           | Indexed subset            | The latest eligible public election for a municipality links to its Wahlcheck page.                                                                                                                    |
| `event_series`                        | Indexed                   | Published series titles, introductions, closing reflections and formats link to `/events/series/:slug`.                                                                                                |
| `events`                              | Indexed                   | 11 published event documents → `/events/:slug`.                                                                                                                                                        |
| `events_articles`                     | Relation or media         | Published event/project associations. Not a standalone search destination.                                                                                                                             |
| `external_projects`                   | Public linked content gap | Related external project titles/descriptions are not extracted; no local detail route. Inclusion needs an explicit published-parent rule and local destination.                                        |
| `feedback`                            | Private                   | Messages and sender details must remain outside public search.                                                                                                                                         |
| `form_responses`                      | Private                   | Submitted forms and contact data must remain outside public search.                                                                                                                                    |
| `job_offers`                          | Indexed                   | 1 published job document → `/jobs/:slug`; role title, organisation name, tasks, qualifications and benefits. Application links and contact notes are excluded.                                         |
| `junction_directus_users_localteams`  | Relation or media         | User/team membership; private identity linkage. Not a standalone search destination.                                                                                                                   |
| `Legal`                               | Folder                    | Directus navigation group without a database table; no documents to index.                                                                                                                             |
| `library_items`                       | Excluded                  | Reusable editor block templates, not published page content. A template is not a publication decision.                                                                                                 |
| `localteams`                          | Context only              | Published team names can match published municipalities in search. Registration and private contacts are excluded.                                                                                     |
| `measure_catalog`                     | Indexing context          | Selects the visible current frontend catalogue and supplies measure URL version names; no independent document.                                                                                        |
| `measure_questions_template`          | Excluded                  | Assessment templates support rating workflows; no independent public destination or search document.                                                                                                   |
| `measures`                            | Indexed                   | 37 published measures in the visible current frontend catalogue → `/measures/:slug?v=…`.                                                                                                               |
| `municipalities`                      | Separate provider         | Published municipality lookup in unified search uses `/api/public/municipalities`; geographic areas also use `/api/area-search`. No municipality documents in local `site_content`.                    |
| `municipality_rating_updates`         | Public history only       | Published update history renders on `/municipalities/updates`; the landing page is indexed, individual update rows are not.                                                                            |
| `municipality_scores`                 | Context only              | Published score summaries enrich municipality results and public pages; they are not standalone full-text documents.                                                                                   |
| `navigation_config`                   | Configuration             | Navigation links are not a publication or search indexing authority.                                                                                                                                   |
| `news_items`                          | Indexed                   | 19 published teaser/title documents plus eligible news blocks → `/news/:slug`.                                                                                                                         |
| `news_journey_photos`                 | Relation or media         | News photo ordering, credits and captions; no dedicated document. Not a standalone search destination.                                                                                                 |
| `organisation_teams`                  | Indexed                   | CMS labels, descriptions and tasks link to `/organisation#team-…` using stable keys. Unchanged seed labels include prepared English and Italian search terms.                                          |
| `organisations`                       | Context only              | No dedicated organisation document or detail route. The linked organisation name is included in published job documents; the collection is not indexed wholesale.                                      |
| `pages`                               | Partial                   | 21 published page documents with legacy HTML contents, plus eligible blocks. A page without contents has no page-level document; a block-only page is discoverable only through supported text blocks. |
| `questions`                           | Excluded raw records      | Only published questions belonging to eligible public elections may appear in Wahlcheck. No separate search document; token editing routes stay excluded.                                              |
| `rating`                              | Folder                    | Directus navigation group without a database table; no documents to index.                                                                                                                             |
| `rating_document_requests`            | Private                   | Account request limits, excluded from indexing.                                                                                                                                                        |
| `rating_documents`                    | Private                   | Team-only evidence and metadata, excluded from search, files and public APIs.                                                                                                                          |
| `ratings_measures`                    | Excluded raw records      | Checked public assessments appear within municipality/measure views. Raw records can contain internal notes and research; never index all fields.                                                      |
| `role_invitation_requests`            | Private                   | Invitation rate-limit state; no public access or indexing.                                                                                                                                             |
| `success_project_tour_media`          | Relation or media         | Tour stop media ordering, credits and captions; no dedicated document. Not a standalone search destination.                                                                                            |
| `success_project_tour_stops`          | Indexed                   | The stop and tour must both be published. Report fields require a published report.                                                                                                                    |
| `success_project_tour_stops_articles` | Relation or media         | Tour stop/project associations. Not a standalone search destination.                                                                                                                                   |
| `success_project_tours`               | Indexed                   | Published tour titles, introductions and closing reflections link to the tour detail page.                                                                                                             |
| `success_projects`                    | Folder                    | Directus navigation group without a database table; no documents to index.                                                                                                                             |
| `team`                                | Folder                    | Directus navigation group without a database table; no documents to index.                                                                                                                             |
| `user_consent`                        | Private                   | Consent records must remain outside public search.                                                                                                                                                     |

### System collections

| System collection              | Inclusion               | Reason or coverage                                                                                                                                                 |
| ------------------------------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `directus_access`              | Excluded infrastructure | CMS configuration, security, editor state or operational metadata; no public search documents.                                                                     |
| `directus_activity`            | Excluded infrastructure | CMS configuration, security, editor state or operational metadata; no public search documents.                                                                     |
| `directus_collections`         | Excluded infrastructure | CMS configuration, security, editor state or operational metadata; no public search documents.                                                                     |
| `directus_comments`            | Excluded infrastructure | CMS configuration, security, editor state or operational metadata; no public search documents.                                                                     |
| `directus_dashboards`          | Excluded infrastructure | CMS configuration, security, editor state or operational metadata; no public search documents.                                                                     |
| `directus_deployment_projects` | Excluded infrastructure | CMS configuration, security, editor state or operational metadata; no public search documents.                                                                     |
| `directus_deployment_runs`     | Excluded infrastructure | CMS configuration, security, editor state or operational metadata; no public search documents.                                                                     |
| `directus_deployments`         | Excluded infrastructure | CMS configuration, security, editor state or operational metadata; no public search documents.                                                                     |
| `directus_extensions`          | Excluded infrastructure | CMS configuration, security, editor state or operational metadata; no public search documents.                                                                     |
| `directus_fields`              | Excluded infrastructure | CMS configuration, security, editor state or operational metadata; no public search documents.                                                                     |
| `directus_files`               | Referenced assets only  | Public pages reference checked assets; file metadata, binary contents and OCR are not indexed as documents.                                                        |
| `directus_flows`               | Excluded infrastructure | CMS configuration, security, editor state or operational metadata; no public search documents.                                                                     |
| `directus_folders`             | Excluded infrastructure | Asset organisation, not independent public content.                                                                                                                |
| `directus_migrations`          | Excluded infrastructure | CMS configuration, security, editor state or operational metadata; no public search documents.                                                                     |
| `directus_notifications`       | Excluded infrastructure | CMS configuration, security, editor state or operational metadata; no public search documents.                                                                     |
| `directus_operations`          | Excluded infrastructure | CMS configuration, security, editor state or operational metadata; no public search documents.                                                                     |
| `directus_panels`              | Excluded infrastructure | CMS configuration, security, editor state or operational metadata; no public search documents.                                                                     |
| `directus_permissions`         | Excluded infrastructure | CMS configuration, security, editor state or operational metadata; no public search documents.                                                                     |
| `directus_policies`            | Excluded infrastructure | CMS configuration, security, editor state or operational metadata; no public search documents.                                                                     |
| `directus_presets`             | Excluded infrastructure | CMS configuration, security, editor state or operational metadata; no public search documents.                                                                     |
| `directus_relations`           | Excluded infrastructure | CMS configuration, security, editor state or operational metadata; no public search documents.                                                                     |
| `directus_revisions`           | Excluded infrastructure | CMS configuration, security, editor state or operational metadata; no public search documents.                                                                     |
| `directus_roles`               | Excluded infrastructure | CMS configuration, security, editor state or operational metadata; no public search documents.                                                                     |
| `directus_sessions`            | Excluded infrastructure | CMS configuration, security, editor state or operational metadata; no public search documents.                                                                     |
| `directus_settings`            | Excluded infrastructure | CMS configuration, security, editor state or operational metadata; no public search documents.                                                                     |
| `directus_shares`              | Excluded infrastructure | CMS configuration, security, editor state or operational metadata; no public search documents.                                                                     |
| `directus_translations`        | Generated text only     | Selected DE/EN/IT YAML keys generate public route search text. The translation collection itself is not a search document source.                                  |
| `directus_users`               | Indexed opt-in subset   | 8 member documents with `show_on_team_page = true`: name and bio only → `/organisation#member-…`. Private profile fields are excluded; visibility is checked live. |
| `directus_versions`            | Excluded infrastructure | CMS configuration, security, editor state or operational metadata; no public search documents.                                                                     |

## Nuxt routes

The shared [public route catalogue](../src/frontend/shared/publicRoutes.ts) contributes **22 canonical public landing pages**, with a German title and searchable title/description text from German, English and Italian YAML translations. Route paths are searchable too. Search extraction, static-hit visibility and the sitemap use this catalogue. The explicit catalogue keeps private routes out of static search.

| Route files or paths                                                                                                                                                                                                                          | Search disposition                                                                                                                                                                                          |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`, `/municipalities`, `/map`, `/stats`, `/measures`, `/projects`, `/contact`, `/register_localteam`, `/news`, `/jobs`, `/organisation`, `/events`, `/data`, `/tools`, `/elections/wahlcheck`, `/municipalities/updates`, `/projects/submit` | Indexed public landing pages. Form entries contain only their public introduction, never submissions or prefilled query parameters.                                                                         |
| `/job-market`, `/werkstudis`, `/praktikum`, `/ehrenamt`, `/abschlussarbeiten`                                                                                                                                                                 | Indexed public job listings and thesis topics.                                                                                                                                                              |
| `[slug].vue`, including `/spenden`                                                                                                                                                                                                            | Published Directus pages and blocks. Page documents use Markdown or legacy HTML. Blökkli contributes searchable blocks.                                                                                     |
| `events/[slug].vue`, `jobs/[slug].vue`, `news/[slug].vue`, `projects/[slug].vue`, `measures/[slug].vue`                                                                                                                                       | Published record documents; measures additionally require the current visible catalogue.                                                                                                                    |
| `events/series/[slug].vue`, `projects/tours/[tourSlug]/index.vue`, `projects/tours/[tourSlug]/[stopSlug].vue`, `elections/wahlcheck/[municipalitySlug].vue`                                                                                   | Dedicated documents with the publication and eligibility rules listed above.                                                                                                                                |
| `municipalities/[slug].vue`, `data/[slug]/index.vue`, `data/[slug]/[collection].vue`, `regions/[ars].vue`, `stats/[ars].vue`                                                                                                                  | Municipality/geographic search and external data navigation; not duplicated as every possible route/filter combination in local Meilisearch. Individual data-product names are not local content documents. |
| `elections/[slug].vue`                                                                                                                                                                                                                        | Alternate municipality assessment view; no additional search document. The canonical municipality result comes from the separate provider.                                                                  |
| `backend.vue`, `elections/thesen/[[access_token]].vue`                                                                                                                                                                                        | Excluded CMS redirect and token editing workflow. Never discover/index token-bearing routes.                                                                                                                |
| `embed/wahlcheck/[municipalitySlug].vue`                                                                                                                                                                                                      | Excluded duplicate embed; link to the canonical public Wahlcheck instead.                                                                                                                                   |
| `feedback/index.vue`, `spenden-statt-schenken.vue`, `measures/sectors/[sector].vue`                                                                                                                                                           | Redirects; use `/contact`, `/spenden` and `/measures` respectively.                                                                                                                                         |
| `measures/sectors/index.vue`                                                                                                                                                                                                                  | Empty placeholder; excluded.                                                                                                                                                                                |

`/ki` is a server-rendered information route retained separately in the sitemap, not a Nuxt page-file entry.

## Index freshness and privacy

Full reconciliation uses the private Frontend-Server identity, selects explicit fields and completes every source read before mutating `site_content`. A failed source read must not prune a partial snapshot. Published jobs now participate in that same snapshot. No permissions or CMS schema changes are needed for indexing them.

The existing Directus hook immediately synchronises pages, supported blocks, news, events, articles, measures and opted-in users. New jobs and public route entries refresh on Nitro startup and scheduled reconciliation (15 minutes in development, one hour in production). Jobs do not yet have an incremental Directus hook. Unpublished/deleted jobs and stale job slugs are nevertheless rejected by the live publication/URL check before the API returns cached hits. Reconciliation removes their obsolete documents. Description changes can remain cached until refresh, as with other periodic cache refreshes; do not treat indexed text as an access-control boundary.

Team documents use the CMS key as their identity. Scheduled reconciliation refreshes team labels, descriptions and tasks. Live checks rebuild the expected destination and discard stale hits. Contact values, email addresses and membership links stay outside team documents. The same reconciliation and live checks cover published tools, event series, tours, tour stops and eligible election detail pages.

## Development index snapshot

After the route/job refresh on 18 November 2026, the local `site_content` index contains **176 documents**:

| Document source                      |              Documents |
| ------------------------------------ | ---------------------: |
| Page blocks                          |                      1 |
| News blocks                          |                     18 |
| Pages with legacy contents           |                     21 |
| Events                               |                     11 |
| News items                           |                     19 |
| Articles                             |                     35 |
| Job offers                           |                      1 |
| Measures                             |                     37 |
| Static pages and former team anchors | 25 (18 pages, 7 teams) |
| Opted-in users                       |                      8 |

Counts describe this development dataset, not deployed content or a guarantee that every public field is searchable. The collection assessment compares source extractors with live collection metadata and document-type counts; it does not inspect private record contents.

## Regression coverage

Run the focused checks from the repository root with the test dependencies installed.
The isolated cases run without a CMS or search server.

```bash
(cd bin/test_suite && node_modules/.bin/tsx --test src/searchReconciliation.test.ts src/uiFixes.test.ts)
```

[Search reconciliation](../bin/test_suite/src/searchReconciliation.test.ts) exercises
the production extractors and visibility checks with synthetic SDK replies.
The suite covers reconciliation, publication, orphan blocks, stale URLs and opted-in users.
It verifies the generated search text for every configured landing page in all
three languages, the five job routes, job field selection and stale job hits.
It also covers report withdrawal while a tour stop stays public, a renamed stop,
an unpublished parent tour and the transition between two Wahlchecks sharing a URL.
The latest public election requires an answered candidate before it appears in search.
[Search state](../bin/test_suite/src/uiFixes.test.ts) checks that unavailable or
malformed team data leaves the result neutral and a late reply cannot replace
a successful retry. [API tests](../bin/test_suite/src/phase6.test.ts) exercise
type-filter validation, search readiness and sanitized highlights.

The browser step needs a running local Nuxt site with current translations
(default `http://localhost:8080`, override with `SLK_TEST_FRONTEND_URL`). On the
development VM run it through the shared build guard.

```bash
~/.local/bin/with-build-budget npm --prefix bin/test_suite run test:search-ratings:browser
```

Both development profiles run the same [rating actions](../bin/test_suite/src/lib/searchRatings.ts)
through [the search flow](../bin/test_suite/src/flows/searchInteractionFlow.ts).
Chromium mounts the real palette, contact page and registration page. It uses
controlled provider replies and blocks non-read requests. The five cases run in
German (360 and 1440 px, light), English (768 px light and 390 px dark) and Italian (1440 px,
dark). They check localized labels, published and older scores, delayed team
lookup, links for regions and administrative areas, and local-team actions.
The update and contact actions must change the localized draft without
remounting the form. Registration must preselect the requested municipality.
No form is submitted.

For embedded search, start at the header input and select a municipality with
the arrow keys. Tab reaches the selected action, Shift+Tab returns to the input,
and Escape from the action restores input focus while dismissing the results.
The browser step activates update and contact with Enter and registration with
Space. It also checks ordinary Tab with no selection or no action, ignores a
composing key event and follows the standalone palette's native tab order to
the update action.

Live index freshness, CMS permissions, physical devices, rendered badge
contrast and drift of the collection inventory require separate verification.

## Dependency review

A read-only frontend `npm audit` on 18 November 2026 reports **60 affected packages: 50 high and 10 moderate**, with no critical advisories. The direct advisory entries concern `picomatch`, `glob` and `minimatch`; affected dependents account for the larger package count. This search change introduces no dependencies and does not alter dependency declarations or lockfiles. Development startup regenerates the translation artifacts before Nuxt loads them. The other CLI/extension dependency trees were not audited in this change. Dependency remediation remains separate work; the audit does not establish runtime exploitability for each affected dependent.
