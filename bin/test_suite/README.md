# Automatic Test Suite

The suite is a TypeScript runner under `bin/test_suite`. It creates disposable Directus data, drives the Directus backend app with Playwright where user-visible backend behavior matters, verifies frontend pages in a browser, and cleans up the created data.

## Running

For the complete local CI/readiness gate with concise output, use
`./bin/slk check ready` from the repository root. It runs isolated tests once,
then the live half of the development suite without duplicating those tests.
`./bin/slk check ready --only dev` includes isolated tests as a prerequisite.
Use `--output json`, `--output full` or `--tail 80` as needed; full logs are retained.
See [the check runner reference](../../docs/CHECKS.md) for all profiles and setup.

Use the development wrapper from the repository root (or `./slk test dev` from `bin/`):

```bash
./bin/slk test dev
./bin/slk test full
```

Or call the suite directly:

```bash
npm --prefix bin/test_suite exec -- tsx bin/test_suite/src/run.ts <backend-url> <frontend-url> <private-cms-env-file> [--full]
```

`../slk test dev` installs missing test tools/browser binaries and launches the TypeScript runner with `tsx`. Use `../slk test full` for the complete writable disposable-fixture profile.

The 2026-11-12 Podman development acceptance passed 298 repository tests,
40 operations/CMS CLI tests, Go tests and all 26 live fast-profile steps.
The final full profile also passes all 104 live steps, including local SMTP capture.
The fast live steps took about 80 seconds; the full live profile took about
394 seconds on this host. These are observed results;
cold builds, dependency/browser installation and the full profile take longer.

Use `SLK_TEST_BACKEND_URL`, `SLK_TEST_FRONTEND_URL` and
`SLK_PODMAN_DIRECTUS_ENV_FILE` with the CLI for an isolated deployment. Mail/contact
and disclosure checks read `TEST_FRONTEND_ENV_FILE` or
`SLK_PODMAN_FRONTEND_ENV_FILE`, then the conventional sibling frontend file.
Prepare the full-profile catalogue with at least eleven measures covering all six
sectors and current legal agreements; the suite does not import production data.

The default **fast** profile runs all isolated tests, then the real CMS/API/browser
jobs and public-navigation regressions, plus the three-language shared-state flow (SSR/hydration, theme persistence and search controls). The **full** profile additionally retains
all existing registration, editorial, candidate, PDF, import/export, contact,
mail-authorization, tour and data workflows. It takes several minutes; it remains
the release check. Both profiles print their names, per-step durations and totals. Run CMS fixture
profiles/security/editor suites serially: catalog and municipality hooks fan out
across the shared database. Isolated unit tests need no such serialization.
Browser checks wait for Nuxt hydration and specific content rather than waiting
for all map tiles/analytics requests to become idle. Do not describe the fast
profile as the complete workflow suite.

For a quick public sanity check against an existing deployment:

```bash
cd bin/test_suite
npm run test:unit
npm run test:public -- https://staging.stadt-land-klima.de
```

For a published Wahlcheck, run `npm run test:wahlcheck-embed -- http://localhost:8080 nettetal`.
This read-only browser check serves the actual static iframe test page on a separate
origin, verifies answering and shared results without site navigation/footer, copies
a standalone result link through the delegated clipboard permission, and checks that
the normal page retains its header. It also checks automatic content height through
mobile resizing, result expansion and restart, rejects forged/malformed sizing
messages, and verifies visible explanation dialogs and host-page step scrolling.
Non-read requests are blocked, so no completion
is recorded. The command also runs Firefox with `network.cookie.cookieBehavior=2`,
verifies that frame storage is actually denied, and checks question input and shared
results without startup exceptions. The full rating/Wahlcheck fixture flow runs the same check against its
published disposable election. See [the manual iframe setup](../wahlcheck-iframe/README.md).

The manual staging operator command `npm run sample:content-translation -- --help` plans
at most a few published navigation titles. It defaults to dry-run; `--apply` runs a bounded
real-provider preparation only with automatic generation disabled. It does not run the
writable CMS fixture suite. See [the staging sample procedure](../../DYNAMIC_CONTENT_TRANSLATION.md#local-off-and-staging-sample-mode).

`npm run test:boundaries` runs Phase 7 editor/visualization checks: all bundle/prop registrations, malformed/cyclic/duplicate block trees, draft history, actual adapter mutation/recovery/identity handling, supported native/compiled Vega interpreter execution, runtime loader URL/credential policy, MapLibre style/geometry validation and actual map-constructor/error branches. These tests need no services or GPU. `phase7.types.ts` adds negative compiler checks against actual installed Blökkli declarations. The default isolated suite includes all of these cases.

CMS translation checks have three profiles. `npm run test:content-translation` runs the
isolated field, format, provider-contract and economical worker tests without services.
`npm run test:content-translation:database` requires the imported local Directus/frontend
and checks actual PostgreSQL transactions, concurrency, budgets, private roles and public
source enumeration. `npm run test:content-translation:reader` starts its own Nuxt server
with both DeepL key variables forced empty, then checks persisted EN/IT overlays, SSR,
restart/revert reuse and publication revocation. Stop other Nuxt dev processes before that
last profile because they share `.nuxt`. Run these service profiles serially; they clean up
their fixtures and never call DeepL. See [setup and coverage](../../DYNAMIC_CONTENT_TRANSLATION.md).

`npm run test:pages` runs the focused Phase 6 contracts in `src/phase6.test.ts`: route/query values, page/template-check coverage, projection/privacy, submission/PDF/newsletter validation, candidate answer ownership, nullable statistics, SLZ metadata, search filtering/sanitization, signed CAPTCHA metadata/replay and municipality project filters. The fast public-navigation flow also solves a challenge with the actual installed ALTCHA web component, checks draft news/series filtering and exercises native chart navigation. `test:unit` needs no running services. Phase 4 cases in `src/phase4.test.ts` check translation generation and real compiler key rejection, session validation/SSR isolation/auth races, malformed external replies, pagination cycles, cache retries and late search responses. It runs actual handlers, helpers, the adapter,
and Vue search reactivity with transport boundaries replaced. Stadt.Land.Zahl
fixtures cover current/older/incomplete/unpublished assessments and upstream
failure without live credentials. `test:public` needs no environment file or CMS
login. It opens eight public pages with two local workers or one deployed worker and blocks every
non-GET/HEAD request. It checks HTTP errors, hydrated content, measure links and
Vue hydration mismatches. It works with the earlier staging deployment as well
as the branch's same-origin public APIs; passing pages do not prove API parity
between versions. It never runs the writable CMS fixture suite on staging.

Browser tests use the actual destination to pace explicit page loads and reloads.
On deployed SLK origins these start at least four seconds apart across tabs and
themes within a process. Public smoke and layout checks already intercept reads.
For these checks the deployed browser starts at most one API or backend read
every 125 ms and one other resource read every 25 ms. Non-read requests remain
blocked. Other suites retain normal browser caching. Local origins, including
the loopback TLS proxy, keep their original parallelism and timing.

`./bin/slk test staging` runs the **full, writable** staging workflow;
it creates and removes CMS fixtures and must not be used as a read-only smoke test.

Mail webhook authorization is part of the full suite. It checks anonymous,
Frontend, local team members and designated administrators rejection before any mail operation,
and administrator access. Without an SMTP capture, the administrator probe uses
a malformed address object to prevent delivery and checks the flow's execution
steps instead. `npm run test:mail-client` separately tests the Nuxt caller's
credential handling, private destination routing (including public URL aliases),
redirects and failures.

For delivery checks, point a disposable development Directus deployment at a
local Mailpit SMTP server, then run this from the repository root:

```bash
TEST_MAILPIT_URL=http://127.0.0.1:18025 ./bin/slk test full
```

These optional checks are for isolated local infrastructure only. They
expect one recipient in Mailpit matching Directus `SMTP_SIMULATED_MAIL_ADDRESS`
or its Compose default. They parse the raw message and inspect the attached
`original.eml` for the expected body and links.
Never use a real relay. Verify the delivery safeguard with the network-disabled
image regressions, without sending any mail. The capture API must belong to that same test SMTP server; keep it bound to loopback. The suite
then verifies successful authorized webhook delivery and both registration mails,
including the welcome activation link. Restore the development SMTP configuration
and remove captured messages after testing. This does not test production mail
delivery or inbox placement. Never direct these capture checks to production.

The focused Blökkli browser regression runs separately against the development
stack (`localhost:8080` and `localhost:8081`):

```bash
cd bin/test_suite
npm run test:blokkli
```

It checks inline edits, autosave failure feedback, local draft preview, updates
in an open preview, failed publication, server draft recovery, publication,
and server-rendered content after reload. Its disposable page, blocks and edit
state are removed afterwards. It uses the admin credentials in `src/directus/.env`.

## What It Covers

The full profile executes:

1. `add_user_flows`: localteam-admin visibility, editor invite screen, editor creation, invited user creation, role assignment, localteam junction, Directus list visibility, and expected invitation email.
2. `rating_wahlcheck_flow`: ratings completion, preview locking/unlocking, score publish/unpublish through the Directus checkbox interface, ranking visibility, published municipality detail checks on desktop and mobile, sector-card visibility, municipality PDF generation, Wahlcheck thesis generation, extra thesis creation, candidate setup, review request, WahlcheckAdmin approval, candidate mail token generation, public candidate answer forms, public Wahlcheck overview, and public Wahlcheck result wizard.
3. `register_localteam_flow`: frontend registration page entry, new localteam request with real Altcha/browser submit, Directus user/localteam/municipality creation, localteam-admin junction, success-state copy, expected welcome email, and the existing-localteam contact path.
4. `erfolgsprojekte_articles_flow`: LokalteamMitglied article contribution without publish access, ErfolgsprojekteRedaktion create/edit/delete/publish access, fully populated published article detail checks on desktop and mobile, projects overview visibility, all overview filters, and savings sort behavior.
5. `ratings_import_export_flow`: global import/export bookmark fields and scope, native JSON export/import with scalar UUID relations, all five ratings as numbers and strings, null ratings, edited notes, and rejection of unsupported rating values. Uses disposable fixture ratings and restores their original values. The export dialog itself is checked manually.

## Test Rules

- Backend visibility must be checked by opening the Directus app and reading rendered HTML. Do not infer visible behavior from permissions alone when the app can be opened.
- Programmatic API calls are acceptable for high-volume setup or bulk data entry, but the critical user-facing controls must still be verified in the UI.
- All generated emails use `@stadt-land-klima.de` test addresses. The suite prints one combined manual email checklist at the end because local development usually has SMTP disabled.
- Every created resource must be cleaned up, including users, editor records, localteams, municipalities, ratings, scores, elections, questions, candidates, and answers.
- Cleanup must delete in foreign-key-safe order.

## Relevant Pages

- Rankings page: `/municipalities?v=<measure_catalog.name>`, for example `/municipalities?v=beta`.
- Register localteam page: `/register_localteam` and `/register_localteam?ars=<ars>&name=<municipality>`.
- Projects overview/detail pages: `/projects` and `/projects/<slug>`.
- Municipality detail/preview page: `/municipalities/<slug>?v=<measure_catalog.name>` and `/municipalities/<slug>?v=<measure_catalog.name>&preview=<token>`.
- Overall Wahlcheck page: `/elections/wahlcheck`.
- Municipality Wahlcheck page: `/elections/wahlcheck/<slug>`.
- Candidate thesis form: `/elections/thesen/<access_token>`.

## Public reads and navigation

Both profiles execute `src/flows/publicNavigationFlow.ts`. Disposable CMS
fixtures exercise every visible catalog (including dotted version names), published
measures, descriptions and version switching, sector filters, comparison ratings,
map/statistics data, public tools, organisation teams, the combined news feed,
parent-scoped CMS blocks, embedded pages and root/nested Vega charts. It checks
unpublished-score and draft-parent exclusions and browser errors during navigation.
The browser uses real Nuxt links for catalog/detail/filter interactions; the remaining
page transitions use the hydrated router and assert that the document is retained.
External map tiles, Stadt.Land.Zahl datasets, exhaustive chart controls and visual
layout still require manual review; these are not implied by a passing HTTP status.

Mounted checks explicitly verify rendered statistics/history charts, organisation
team tasks, carousel project cards, a search cloud's publication filtering, and
rapid chart/detail unmounts. Team and cloud browser cases supply deterministic
public response fixtures; separate real API assertions verify CMS projections.
`publicReads.test.ts` additionally covers pagination boundaries, dotted catalog
names/map coordinates, actual score joins, interface aliases, private parent/tour
report scope, chart collection/field allowlists, same-catalog publication coverage,
and catalog-ID-to-name search enrichment. These checks catch empty fallback widgets
that a heading/HTTP-200-only smoke test would miss.

Check the TypeScript test harness separately with `npm run typecheck`. The other
standalone checks are `test:contracts`, `test:blokkli:adapter`, `test:blokkli`,
`test:mail-client`, `test:security:helpers`, `test:security:preview`, and
`test:security:migration`; security commands requiring service URLs also need the
backend, frontend and `.env` arguments shown above. Migration asset scanning must
use the **freshly built** public directory via `TEST_FRONTEND_BUILD_DIR`.

Phase 8 permanent-check regressions are in `src/phase8.test.ts`: source/config coverage, deliberate strict compiler failures, build/mount wiring, checked search documents, Node proxy forwarding and unknown Directus error shapes. `phase5.test.ts` also checks actual native button click forwarding and attributes. `publicReads.test.ts` covers navigation singleton reads and nested public projection. These isolated tests are included in `npm run test:unit` and require no services. The full application gate is `npm --prefix src/frontend run typecheck`; it includes `lint:types` across all maintained TS/Vue and checked JS tooling. `.ts-baseline.txt` and its refresh command have been retired.

For focused tour/editor acceptance without rerunning unrelated workflows:

```bash
npm run test:tours -- http://localhost:8081 http://localhost:8080 ../../src/directus/.env
```

This runs the existing Tour Series assertions with disposable fixture setup/cleanup. Keep it serial with all other fixture suites. The shared Blökkli pointer helper pans the transformed artboard using real wheel events, keeps field clicks clear of fixed toolbars and waits for canvas hit testing; it does not use synthetic DOM editing events.

Directus extension regressions run with `npm run test:extensions` (`src/directusExtensions.test.ts`) and are included in `test:unit`. They check all maintained compiler/prebuild configurations and source inclusion, consent endpoint authentication/schema resolution, service-role exemptions and required legal agreements, report database wiring, Unsplash authentication and actual radio-selector rendering. These isolated cases need no services. From the repository root, `./bin/slk extensions check` checks extension sources; `./bin/slk extensions check --build` also builds the bundles, with each package’s `prebuild` enforcing its compiler. Install each extension’s locked dependencies first with `npm ci` in its directory. See [project decisions](../../PROJECT_DECISIONS.md#quality-gates-and-remaining-work) for compiler gates and acceptance boundaries.

CLI regressions run through `npm run test:cli` and are included in `test:unit`. Install the CLI lockfile first (`npm --prefix ../../src/directus/cli ci --include=dev`). These cases use isolated HTTP/filesystem fixtures with no live CMS requirement. Compiler-negative/startup probes remain in `npm --prefix ../../src/directus/cli run test:gates`; live flow/dashboard and tour migration tests are separate serialized commands.

Security follow-up: `securityHardening.test.ts` is part of the fast unit gate and covers actual sanitizer, quota, math, form, session, search, PDF, mail-escape and core guard/cutover implementations. `TEST_REDIS_URL=redis://<local-redis>:6379 npm run test:security:redis` separately checks the real Lua window with 100 parallel requests across two clients and removes only its unique test key. Do not point it at production. `npm run audit:dependencies -- /private/report/directory` audits all maintained npm lockfiles, writes JSON reports and exits 1 for high/critical findings or 2 for registry/tool failures. The weekly GitHub workflow deliberately fails on known findings and requires no deployment secrets.

### Styles and browser engines

`npm run test:styles -- http://localhost:8080` is an explicit read-only CSS/interaction gate (separate from the fast default). It checks desktop/mobile light/dark themes, viewport centering, no overflow, card padding, shared CanonicalButton corners and navigation open/close. It aborts non-GET/HEAD requests. `src/cssMigration.test.ts` and the editor-variant SSR case in `src/phase5.test.ts` run in the fast unit gate.

Install engines and their platform requirements using Playwright's supported instructions, then select an engine:

```bash
TEST_STYLE_BROWSER=firefox npm run test:styles -- http://localhost:8080
TEST_STYLE_BROWSER=webkit npm run test:styles -- http://localhost:8080
```

For a local production TLS proxy, use its URL and trust only its temporary certificate in Node HTTP test clients with `NODE_EXTRA_CA_CERTS=/private/test.crt`. Do not disable TLS verification. For Chromium's speculative stylesheet requests, also set `TEST_HTTPS_CERT=/private/test.crt`: the harness pins that certificate's public key, with no blanket certificate-error flag. The public unit fixture contains no private key. Native OS/browser acceptance is distinct from running an engine inside Linux. Production nonce/CSP checks remain `npm run test:security:csp -- <https-origin>`; the full writable profile is for disposable local/staging data, never production.

The style gate waits for Nuxt's build metadata response before forcing another full navigation. This prevents WebKit from reporting an intentionally aborted metadata fetch as an application error; runtime errors are still asserted rather than filtered away.

## Podman deployment checks

The isolated unit suite includes `src/podman.test.ts` for the rootless deployment
policy, denied host/runtime drift, private environment-file modes, runtime environment
mounts/reloads and derived
seccomp syscall rules. After preparing a rootless production acceptance stack,
run `npm run test:podman`: it audits actual runtime/kernel controls, checks
read-only roots, Node worker/child support, Typst and seven HTTP/CSP routes. It
needs local Podman and the same `SLK_PODMAN_PROJECT`/port/environment-file settings
as the deployment. See [PODMAN.md](../../PODMAN.md) for transfer, rollback and
remaining full workflow/reboot/mail acceptance.

`npm run test:security:caddy` builds the pinned optional Caddy gateway and validates
production/staging configs with disposable trusted TLS and Node upstreams. It
checks encoded query/path guards, forwarding headers, nonce CSP, private
referrers/logs, body limits, maintenance and independent asset/page budgets. Podman
and OpenSSL are required. `SLK_CADDY_IMAGE` selects a prebuilt reviewed image;
`SLK_CADDY_SECCOMP` optionally supplies the derived Podman profile. No real CMS
data, credentials or email are used. See [Caddy migration](../../caddy/README.md).

## Public UI feedback acceptance

Run `npm run test:ui-feedback -- http://localhost:8080` for German/English/Italian, desktop/mobile and light/dark homepage, municipality hero, keyboard toggle and city-filter icon checks. It needs one complete published assessment and one in-progress municipality; it does not create or modify content. Screenshots are written to `/tmp/slk-home-*.png`.

The default development suite covers map progress redaction and statistics-to-assessment deep links with disposable data. `npm run test:municipality-ux:live -- http://localhost:8080` additionally checks native PDF export and chart interactions.

## Interactive data dashboard fixtures

`npm run test:data-page` includes the overview contract, two-metric configuration,
whole-bin mark selection, exact feed binding, URL/snapshot isolation and legacy
compatibility regressions. The same unit tests run in the shared readiness gates.

`npm run test:data-dashboard:browser` starts isolated CMS/data API fixtures and a
Nuxt development server on loopback port 8080, then exercises the actual dashboard
and shared histogram/dialog components at desktop and 340 px touch-mobile widths,
plus a dark, reduced-motion tablet with WebGL disabled. It checks touch polygon
previews, actual detail-chart bar clicks, history and snapshot recovery. Keep
that port free, or set `SLK_DASHBOARD_TEST_PORT`. It requires locked frontend/test
packages and an installed Playwright Chromium. Screenshots and the private Nuxt
log are saved under `.reports/checks/dashboard-browser/`. No application database,
external services or publication pointers are changed. Mock replies do not
establish scientific parity or deployed backend delivery.

`npm run generate:overview-contract` regenerates the JSON Schemas/examples shared
with the Stadt.Land.Zahl backend agent. The unit test rejects a stale handoff.

## Disposable CMS bootstrap regression

Run `npm run test:bootstrap` from this directory after building the local Directus
and database images. This creates a random-named internal network and tmpfs-backed
database/CMS containers, then removes them. It uses fixture credentials and never
connects to the application database. It covers an interrupted core bootstrap with
zero users, protected initial-administrator recovery, the complete private import helper, and canonical YAML schema and required-folder import
and the preview-token backfill after schema creation. Existing-token preservation
and verified-municipality exclusion are checked. Full application startup and
native/deployed verification remain separate acceptance gates.

## Public search and rating actions

Both development profiles run the search palette against controlled provider
responses. The rating cases start at the search input, use the keyboard to
reach secondary actions, and verify contact drafts and registration prefills.
To repeat only the rating actions against a running local site, use
`npm run test:search-ratings:browser` in `bin/test_suite` through the development
VM build guard. The [search regression guide](../../docs/SEARCH_COVERAGE.md#regression-coverage)
includes the commands for the browser step and the isolated publication checks.

## Header and timeline acceptance

`npm run test:header-navigation:browser` uses the running website at `http://localhost:8080` (override with `TEST_FRONTEND_URL`). This read-only Chromium flow checks full-viewport news/events strip backgrounds, page-aligned compact month pills that fill available rows, scrollbar gutters, slow-trackpad navigation reveal, reversal-noise resistance, intermediate animation frames, downward month-strip shadows, stable search-input geometry while scrolling, search/navigation overlay handoff with a persistent translucent backdrop and no lost query, Escape priority, pointer restoration and reduced motion at 340/768/1280/1920 px. It requires published navigation with at least one dropdown. Screenshots are saved under `.reports/checks/header-navigation/`; native/deployed acceptance is separate.
