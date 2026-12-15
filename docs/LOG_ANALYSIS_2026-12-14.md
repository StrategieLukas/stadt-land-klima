# Production log investigation, 13–14 December 2026

The window runs from **13 December 05:00 to 14 December 05:00 UTC**. The highest-priority fixes are to correct CampaignManager's CMS destination, preserve API errors through Caddy, and distinguish missing geographic coverage from a broken publication in StadtLandZahl. The Nuxt CMS failures need better diagnostics before assigning a single cause.

| Digest evidence | What failed                                                                                                                           | Confidence                                                                                   |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| E1              | 99 StadtLandZahl proxy 503s became 99 empty 502s at the SLK edge. Two collections account for the upstream errors.                    | High for the chain. Individual area queries were redacted.                                   |
| E2              | 85 Nuxt public API failures in 18 short bursts. Heavy load coincided with 41.                                                         | High for the counts and pressure. The failing CMS operation is unresolved.                   |
| E3 + E4         | Ten CampaignManager requests appeared at both layers. Eight called a retired CMS URL. Two research jobs failed for different reasons. | High for the destinations and research failures. The connection failure remains unexplained. |
| E5 + E6         | Two SMTP connection failures broke Directus health checks. A later SMTP authentication rejection was a separate event.                | High. No failed user email was established.                                                  |

## Follow-up on 14 December

The staging collector is running again. The application changes below are in source and require separate releases. The incident analysis that follows describes the versions running during the original window.

- **SLK staging branch.** The API bypasses Caddy's page maintenance fallback. Tests exercise upstream 502/503/504 responses and disconnections with maintenance running and stopped. The frontend container checks [Nitro liveness](../src/frontend/server/api/liveness.get.ts) every 15 seconds. Release checks retain the homepage and real CMS reads. Catalog requests share work only inside a single server render. Invalid JSON and catalog validation failures retain the CMS correlation ID when available. Direct chart summary reads have a timeout and no implicit retry. Selected SLZ chart operations now have fixed log labels. These changes reduce duplicate work and make a recurrence diagnosable. The exact cause of the 85 production CMS errors remains open.
- **CampaignManager main.** The example uses the dedicated Directus host. The server rejects the retired destination before sending credentials, and transport failures gain bounded audit categories. Production still requires an explicit `SLK_URL` change and authenticated read verification. News discovery retains candidate links on a provider failure and stops querying. Later checks still determine whether the articles are usable. Identity research stops offering tools after 16 rounds to leave room for a final answer inside the existing 44 graph steps. A model can still fail or have insufficient evidence.
- **Mail.** The [mail monitors](MAIL_MONITORING.md) require host installation. They reuse the five-minute SMTP check and alert through Discord without sending test email. The Directus liveness/dependency separation already exists in this branch. SMTP connectivity and credentials require independent checks. No relay configuration, public permissions or production application settings were changed.

### Staging log recovery

The enabled `slk-vector.service` had been inactive since 9 December around 19:06 UTC. Its stop reason was no longer in the retained journal. Starting the service with its existing checkpoints on 14 December at 16:00 UTC restored live Nuxt and Directus logs and replayed the retained application journal from 05:50:33 UTC. Vector reported seven unreadable disk-buffer events. No CampaignManager stack was running on that host.

Retained syslog supplied **289,400** structured application records from 12 December 20:37:32 to 14 December 05:50:32 UTC. The per-file totals were checked in VictoriaLogs under `environment:staging service_name:syslog-archive migration:="slk-app-20261214"`, grouped by `source_service`. The archive excludes 88 unstructured lines. Query it separately for this historical window. Earlier missing records back to 9 December could not be recovered from those files. See [staging collection alarms](CENTRAL_LOGGING.md#staging-collection-alarms) for the staging scrape and two active rules.

Within the digest window the archive has 67,924 Nuxt and 144,041 Directus records. At 22:10:03–08 UTC on 13 December, 13 Nuxt CMS read diagnostics recorded 503s and eight Nuxt request failures recorded 500/502s. The diagnostics can overlap requests. A separate Directus server probe returned 503 at 22:04:33. These staging observations carry no implication about the specific cause of the production failures.

## CampaignManager server and web (E3, E4)

The ten web 502s match ten server 502s by method and completion time within 20 ms. The outer Caddy also recorded ten. Count these once. All 116 CampaignManager PostgreSQL rows were 58 checkpoint starts and 58 completions.

### Eight GETs used the retired SLK API

For each GET, the server audit correlation ID joins the incoming request to one outbound HTTPS call to `www.stadt-land-klima.de`. Recomputing the SHA-256 fingerprints of the encoded paths using CampaignManager's `audit/api/AuditContext.kt` gives these exact matches.

| Incoming route      | Count | Outgoing path                    | Fingerprint prefix |
| ------------------- | ----: | -------------------------------- | ------------------ |
| `/api/policy-goals` |     6 | `/backend/items/measure_catalog` | `c364fda6`         |
| `/api/municipality` |     2 | `/backend/items/municipalities`  | `610ca54a`         |

CampaignManager's `.env.example` still gives the website's `/backend` as `SLK_URL`. Its `DirectusStadtLandKlimaPolicyGoalClient.kt` appends `/items/…`. SLK's [production Caddyfile](../caddy/Caddyfile.production) imports [legacy CMS rules](../caddy/legacy-cms.caddy) that return **410 Gone** for these API paths. The [dedicated Directus origin](../caddy/directus.caddy) serves them without the prefix.

There are two distinct issues to verify. All eight `external.http.completed` records say `transport_failure` with no HTTP status after 51–5,856 ms. No matching website CMS access row appears during those calls. The 519 website CMS 410s elsewhere in the window cannot be attributed to these requests. `audit/api/HttpAudit.kt` records a missing response without the exception class. DNS, connection, TLS and client failures remain distinguishable only with further evidence. A working connection to the old URL would still fail.

**Fix first.** Set the server's production `SLK_URL` to `https://directus.stadt-land-klima.de` through the configuration workflow. Correct the example and check each environment separately. Keep the token server-only and the old alias closed. From the server container, verify DNS, connection and TLS, then use its existing service identity to check the catalog, measures, success projects, municipality and ratings reads. Verify field access and response decoding before changing any policy. Keep public permissions unchanged.

Add a bounded failure category to the HTTP audit and a configuration regression test for the retired base. Exercise a cold catalog refresh and municipality lookup, then a refresh failure with a valid snapshot. `PolicyGoalCatalogService.refreshStaleSnapshot` already reuses nonempty snapshots. Check why none was usable here. Verify both incoming routes return 200 with usable data.

### Two research POSTs

- **17:07:08, `/research/news/target`.** The first of seven planned searches returned eight results. DuckDuckGo HTML and Lite then returned HTTP 202 challenge pages. `skills/research/news/NewsTargetDiscovery.kt` treats this provider failure as fatal and discards the collected results. Preserve validated candidates and direct links when sufficient, flag partial coverage and respect the provider cooldown. With insufficient evidence, return an explicit source-unavailable result. Test success followed by a challenge and a challenge on the first query.
- **21:35:30, `/research/person`.** Koog exhausted the **44-step** limit in the identity phase, 60 ms before the server 502. Search challenges and failed page fetches reduced the evidence available. The observed Mistral calls returned 200. In `skills/research/person/ai/ResearchAiClient.kt`, stop repeated unproductive tool calls, reserve steps for finalization and allow an explicit insufficient-evidence outcome. Test repeated failures at the existing cap. Keep the permission gate and update the research inventory if the budget or tools change.

The research warnings also included raw search terms and provider text. Log the task, provider, failure category, attempt and result count instead. Test that names, queries and challenge contents stay out of warnings.

## StadtLandZahl and the SLK gateway (E1)

The StadtLandZahl web container on the monitoring host logged **108 collection 503s**. Matching each Nuxt 503 to the nearest unused upstream error within 500 ms accounts for all 99, leaving nine upstream rows unmatched. This is a timing estimate because there is no shared ID. Separately, all 2,880 logged pipeline health 503s were on a different path. Check pipeline readiness independently.

| Collection and operation          | Upstream errors | Estimated Nuxt matches |
| --------------------------------- | --------------: | ---------------------: |
| `town-greenness/summary`          |              56 |                     51 |
| `traffic-calmed-downtown/summary` |              48 |                     44 |
| `town-greenness/timeseries`       |               4 |                      4 |

### Reproducible SLZ API defect

The following read-only checks bypassed both applications and the website gateway. For each area, SLZ's own `GET /api/areas/{ars}/` resolved the exact code. Both `GET /api/collections/{slug}/render/?area={ars}` calls returned 200 with matching `area_ars`. I followed the returned `render_elements[].vegalite_spec.data.url` values verbatim on SLZ's local HTTP service. Each linked response retained its render's `X-Dataset-Version`, version 1 for greenery and version 2 for downtown. No client constructed the chart parameters.

| Area advertised by SLZ              | Greenness summary | Greenness series | Downtown summary |
| ----------------------------------- | ----------------: | ---------------: | ---------------: |
| Berlin `110000000000`               |               503 |              503 |              200 |
| Eberbach association `082265001000` |               503 |              503 |              503 |
| Eberbach town `082265001013`        |               503 |              503 |              503 |
| Heidelberg `082210000000`           |               200 |              200 |              200 |
| Hamburg `020000000000`              |               200 |              200 |              200 |

The two failing URL forms are `/api/collections/{slug}/summary/?area={ars}` and `/api/collections/town-greenness/timeseries/?field=ndvi_mean&area={ars}`. The actual chart uses `ndvi_mean`. An earlier manual probe with `greenness_score` also failed. SLZ returned `verified_distribution_missing` and `verified_greenness_timeseries_missing` respectively. Berlin and the Eberbach association are marked suitable for municipal rating by SLZ. That flag alone does not guarantee product coverage.

**The inconsistency is proven.** A read-only check of the published comparison documents found zero matching state memberships and no expected greenery history for Berlin and both Eberbach codes. The greenery manifest explicitly omits Berlin for `invalid-osm-vegetation-geometry`. Neither Eberbach code has a matching downtown parent or membership. The successful controls have the relevant comparisons. SLZ's `src/apps/data_sources/{greenness,downtown}/readers.py` rejects those lookups. Its `src/apps/api/collections_views.py` maps validation exceptions and missing or corrupt artifacts to the same 503. It nevertheless advertises these chart links on successful renders.

**Upstream fix.** Check membership against the same publication before emitting each chart. Use the existing omitted-element mechanism and a documented unavailable-area response for intentionally uncovered scopes. Preserve usable aggregate data. Reserve 503 for actual publication or service failures. Validate the Berlin geometry and determine the intended coverage of Eberbach before changing either cohort. Test every emitted URL against the table and include a corrupt-artifact case. Keep [SLK validation](../src/frontend/shared/contracts/slz.ts) strict until there is an explicit no-data contract. The original 99 queries were redacted, so their individual areas and precise failure reasons cannot be reconstructed.

**Separate SLZ pipeline findings.** The machine health endpoint intentionally returns 503 when degraded. A post-window status sample listed 11 of 21 products degraded. The 2026 greenery candidate failed because pinned inputs changed. Review those inputs and prepare a deliberate new revision through SLZ's publication workflow. Downtown reported healthy despite the broken links. The SLK score ingestion asset in SLZ's `src/dagster_pipelines/assets/stadtlandklima.py` defaulted to the retired website backend on the inspected workers. Its pipeline status reported HTTP 410. Set `STADTLANDKLIMA_BACKEND_URL=https://directus.stadt-land-klima.de` in the SLZ worker configuration, then verify its own login and complete counted `municipality_scores` read against [the dedicated policy](../src/directus/policies/API-StadtLandZahl.yaml). This is separate from CampaignManager's `SLK_URL`. Neither pipeline finding establishes a cause for any individual historical proxy response.

**Fix the edge independently.** The [Nuxt proxy](../src/frontend/server/api/stadtlandzahl/%5B...path%5D.ts) in the incident build tried the server base before the public base when both were configured. It accepted the first HTTP response and fell back only on a thrown fetch failure. The selected origin was not logged. Every Nuxt 503 has a website Caddy 502 within 9 ms, with a zero-byte body. Caddy logged 99 errors handling the original error. [The frontend handler](../caddy/application.caddy) sends 502/503/504 responses to maintenance. [The release script](../podman/release/run.sh) stops maintenance after startup. Podman metrics show the service exited on 4 December at 11:24 UTC and stayed stopped.

Route API responses around the HTML maintenance fallback, including its error handler. Preserve the appropriate HTTP status, replace error bodies with local generic JSON and keep reviewed reasons in private logs. For connection failures, provide a bounded JSON error even when maintenance is stopped. Keep maintenance for document navigation. Extend [Caddy tests](../bin/test_suite/src/caddySecurity.ts) with the fallback both running and stopped. The newer Nuxt fallback in `6798436d` helps transient failures. It cannot supply an unpublished comparison.

## Nuxt public API (E2)

The 85 errors comprise 34 catalog 502s and 51 HTTP 500s across site layout (31), measures (12), page by slug (4), blocks (2) and news (2). All had `failureKind=unknown` and the generic user-agent category. The website edge showed no corresponding extra 5xx responses beyond E1. Server-side rendering can return a 200 with missing content. For example, two block failures at 19:48:14 were immediately followed by `app.pages.index.failed` in the [homepage loader](../src/frontend/pages/index.vue). One page render can generate several API attempts, so the visitor count is unknown.

**Load coincided with several bursts.** Grouping consecutive failures at most one second apart yields 18 groups. In three busy UTC minutes, Caddy saw far more frontend requests than the median seven per minute.

| Minute       | Nuxt failures | Frontend requests | Caddy 499s |
| ------------ | ------------: | ----------------: | ---------: |
| 13 Dec 17:06 |            12 |               175 |        113 |
| 13 Dec 21:01 |            17 |               317 |        185 |
| 14 Dec 00:54 |            12 |               129 |        117 |

Those periods also show high CPU wait, Directus PostgreSQL latency warnings and container health-check timeouts. At 17:06 the median Directus item read took 1,102 ms versus 54 ms across the window. The public homepage probe timed out at 17:06:13, its only failure in 2,880 samples. The other 44 errors occurred outside these minutes. At 03:02:26 two measures calls failed and the same route succeeded at 03:02:28.

**What remains unknown.** All 179,843 logged Directus item responses were 200. No deployed `parseCms` validation warning appeared. The [catalog handler](../src/frontend/server/api/public/catalogs.get.ts) collapses every exception into 502, including errors in [catalog reads](../src/frontend/server/utils/municipalityPageData.ts). The other handlers can propagate exceptions as 500. The incident build lacked upstream request correlation. Intermittent request or response-processing failures fit the evidence better than a permanent policy or schema error. The logs cannot identify the exact exception.

**Why the CMS logs can look healthy.** In the pinned Directus 11.17.4 runtime, `@directus/api/dist/app.js` installs `handlePressure` before `middlewares.before`, where the [SLK request logger](../src/directus/extensions/custom-slk-interfaces/src/security-audit/index.ts) attaches its ID and completion listener. During overload, the API can reject a request before either runs. The 13 recovered staging CMS read failures at 22:10 were all 503s despite only successful matching collection reads in the Directus completion stream. That is consistent with early rejection. It does not identify which layer sent the historical 503s. The new `request.error` observer emits `directus.pressure.rejected` only for the specific Directus API overload error. Compare that signal with Nuxt CMS failures before considering any load mitigation beyond the changes above. Leave the pressure limiter enabled.

**Next checks and fixes**

1. Verify [CMS fetch diagnostics](../src/frontend/server/utils/publicCmsObservation.ts) and [validation diagnostics](../src/frontend/server/utils/parseCms.ts) from `6798436d` on the next release. Capture resource, stage, attempt, duration, bounded cause and both request IDs where available. Cover body decoding and the catalog limit explicitly. Keep raw payloads and credentials out of logs.
2. Reduce duplicate work. 74 of 85 failures have another same-route failure within 100 ms. The default in `ofetch` 1.5.1 retries GET once on 500 or 502, which can amplify a burst. Trace parent renders before attributing pairs to retries. Coalesce identical public catalog reads within a render and limit retries to one layer with a shared deadline. Keep preview and authenticated reads isolated. The current [layout handler](../src/frontend/server/api/public/site-layout.get.ts) already drops the incident build's separate municipality query.
3. Replay concurrent homepage and missing-page requests in a test environment, including cancellations, slow CMS responses and invalid data. Check rendered navigation and content alongside status codes. Measure request multiplication, timeouts and CPU wait. Consider a lightweight frontend liveness endpoint in place of rendering the full homepage every 15 seconds. Keep the external page probe.

## Directus mail dependency (E5, E6)

At **02:38:02 and 02:38:13** the SMTP check on port 2465 logged IPv6 `ENETUNREACH` and IPv4 `ECONNREFUSED`. Both immediately preceded a Directus 503 and a Podman failed health check. Stalwart SMTP and HTTP counters reset between 02:37:55 and 02:38:25, consistent with a relay restart. The next Directus check returned 200 at 02:38:27.

At **03:00:07** the five-second health command timed out. At **03:00:09** Nodemailer logged `EAUTH`, SMTP 535 on `AUTH PLAIN`. There was no third recorded Directus 503. Similar rejections occurred just after 03:00 on 11–13 December. Check scheduled relay and authentication-directory work against that time, then verify the configured identity and inspect delivery counters for existing messages. The evidence does not establish a permanently invalid password.

The [Compose health check](../podman-compose.yaml) in the incident build called `/server/health` with a ten-second interval. The [newer health design](CENTRAL_LOGGING.md#dependency-health-and-native-severity) uses `/server/ping` for liveness, `/server/info` for readiness and a separate five-minute dependency probe. Verify that split and alert on persistent mail failures without restarting a healthy CMS. These events do not explain E2.

## Coverage and reproducibility

I compared production VictoriaLogs, VictoriaMetrics, Podman events and the StadtLandZahl web logs against the revisions recorded in container metadata. SLK ran `5bc64cc8db83` and CampaignManager reported `5f3b95449418`. Use `git show <revision>:<path>` for incident code. Local links follow the current tree. CampaignManager Kotlin paths are relative to `server/src/main/kotlin/de/stadtlandklima/campaign/`. The digest marked each SLK source partial by one unclassified row.

**Staging has a collection gap.** The last centralized staging Nuxt and Directus rows were at 19:04:45 UTC on 9 December. All 2,880 staging website probes succeeded during the analysis window, although container metrics show a brief stop. Check the [staging Vector source, cursor, filters and delivery](CENTRAL_LOGGING.md#staging-and-production-in-the-same-store) against the local journal. Verify CampaignManager is expected to run there before treating its silence as an outage. Alert on stale source timestamps independently of error counts.

For the analyser, retain only allowlisted route classes and failure categories. Join CampaignManager server and external calls privately by correlation ID, mark likely gateway duplicates, and separate health probes from user operations. Keep timing matches distinct from ID matches. No raw identifiers, credentials or research queries are needed in the digest.
