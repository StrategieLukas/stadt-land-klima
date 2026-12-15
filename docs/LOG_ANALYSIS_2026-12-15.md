# Overnight log investigation, 14–15 December 2026

**Window** from 14 December 05:00 inclusive to 15 December 05:00 exclusive, UTC. The main confirmed production failures were empty SLK gateway responses, three homepage probe timeouts and unavailable CampaignManager policy goals. The PostgreSQL alert was a rejected connection. The original findings are followed by the [implementation and follow-up checks](#follow-up-after-approval-on-15-december).

I compared all 20 stored analyser groups, including the 15 omitted from the email, with VictoriaLogs, VictoriaMetrics, container events and StadtLandZahl web logs on `data2`. I checked the incident code using Git revisions. The report counts requests and diagnostic records separately. It cannot identify how many people were affected.

| Component                  | Revision and evidence                                                                                                                                                      |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SLK production             | Podman metrics identify `5bc64cc8db83`. The staging fixes below were absent.                                                                                               |
| SLK staging                | Release logs show `8927b2fe3dc9`, then `d6abd237c01d` for the public API bursts, a failed `ca9e800e36bf` release, rollback and successful `7a0c06e7ff10` update at 23:16.  |
| CampaignManager production | Compose replaced the previous release during 17:26–17:27. Server and web started with `fd1632fc152c`. The local `activity-flows` branch already contains subsequent fixes. |

## 1. CampaignManager policy goals failed four times (E5, E6)

At 19:22:38, 21:50:15, 21:55:48 and 21:56:17, all four server 502s were authenticated GETs to `/api/policy-goals`. Each has a matching web 502 within 3 ms and an outer gateway 502 within 5 ms. Count four failed requests across those layers.

**Confirmed.** Joining by the server audit correlation ID gives one outbound GET per failure to `www.stadt-land-klima.de`. The SHA-256 fingerprint of `/backend/items/measure_catalog` matches all four. That route is retired under the [SLK gateway rules](../caddy/legacy-cms.caddy). Each audit says `transport_failure` without an HTTP status after 439–1,204 ms. No website CMS access row appears during these attempts. The deployed `DirectusStadtLandKlimaPolicyGoalClient.kt` switches to the published API only after receiving HTTP 410. It never received that signal. A failed transport and a stale destination both need attention. DNS, connection and TLS failures cannot be distinguished retrospectively.

**Proposed fix.** Use the dedicated server-side `SLK_URL=https://directus.stadt-land-klima.de` through the managed configuration process. CampaignManager already has retired-URL rejection, bounded transport diagnostics and optional co-located host mapping in `df4d3c44` and `62172ee8`. Verify reachability from the server container before using any mapping. Test a cold catalogue refresh, municipality lookup, authorized field access, decoding and reuse of a valid snapshot during a simulated failure. Keep credentials server-side. No evidence supports opening public permissions. Live configuration and release work need separate authorization.

## 2. SLK returned 109 empty production 502s (E2, E7, E10)

All 109 website frontend 502s had zero-byte bodies. Caddy logged 109 failures in its error handler. The incident [gateway configuration](../caddy/application.caddy) routed 502/503/504 responses to a maintenance service that Podman metrics show had exited on 4 December. This hid the original failures. The 111 E2 records and three E10 records reconcile to 109 requests.

### 101 StadtLandZahl collection requests

The incident [proxy](../src/frontend/server/api/stadtlandzahl/%5B...path%5D.ts) preferred the configured server base, then the public base on a thrown fetch failure. It accepted the first HTTP response, including a 503. It did not log the chosen base. Each Nuxt 503 matched a distinct collection 503 on the upstream web service within 239 ms and a distinct empty Caddy 502 within 14 ms. I used the nearest unused record within 500 ms. These are timing matches with no shared ID or historical area code.

| Upstream operation              | All upstream 503s | Likely matches to Nuxt |
| ------------------------------- | ----------------: | ---------------------: |
| Town greenness summary          |                63 |                     50 |
| Traffic-calmed downtown summary |                48 |                     43 |
| Town greenness series           |                19 |                      7 |
| Cycleway infrastructure series  |                 1 |                      1 |
| Total                           |               131 |                    101 |

**A current incompatibility is reproducible.** After the window, read-only GETs against the monitoring host's local collection API returned 200 for all three greenness summaries below. I ran the actual JSON through SLK's [SummarySchema](../src/frontend/shared/contracts/slz.ts), also unchanged in `7a0c06e7`.

| Control area   | Response                                   | SLK validation          |
| -------------- | ------------------------------------------ | ----------------------- |
| `082210000000` | Populated aggregate                        | Pass                    |
| `110000000000` | `no_data`, invalid OSM vegetation geometry | Fails on null aggregate |
| `082265001000` | `no_data`, outside the published cohort    | Fails on null aggregate |

The current upstream can explicitly distinguish absent coverage. The historical 503 handler also covered missing or damaged published data. The controls demonstrate a present rendering risk without proving all prior requests had the same cause.

The separate pipeline health path logged 2,881 service-unavailable messages. All 2,880 scheduled probes failed. At window end the exporter reported 11 of 21 products degraded and 124 deadline findings. Greenness was degraded. Downtown and cycleway were healthy. Check overdue products and publication integrity with the StadtLandZahl operator independently of SLK's contract fix.

**Proposed fix.** Accept a null aggregate only for a checked no-data result. Preserve valid portions of partial results, show localized unavailable states, skip pointless retries and keep malformed success responses and integrity errors visible. Test the three controls, partial coverage and malformed payloads through [collection loading](../src/frontend/composables/useCollectionResources.ts) and chart rendering. Verify the API status and safe JSON protection already on staging in `3f862dd3` and `73a07142`. Add a document-navigation fallback that still returns a useful error when maintenance is stopped.

### Five page requests and three newsletter POSTs

- **Pages.** Five request IDs each produced a Vue error and a request failure. E2 contained seven of these rows, E10 the other three. At 07:14:27 and 21:58:47 each page failure followed two municipality 502s (E7). Three more pages failed at 14:14:58 during a burst of 18 public API failures. The timing fits failed server-side reads. Parent IDs are missing.
- **Newsletter.** At 17:50:07, 17:50:12 and 17:50:17 each failure had a same-request Listmonk diagnostic with status 400 just before Nuxt returned 502. Eighteen other subscriptions returned 200. The [handler](../src/frontend/server/api/newsletter-subscribe.post.ts) logs both operations under the same event. The failure classifier labels any `FetchError` as network even when an HTTP response exists. List lookup rethrows a 400, so subscription rejection is the likely stage. The input and provider reason are unknown.

**Proposed fix.** Separate list lookup from subscription diagnostics. Return a localized, privacy-safe validation response for confirmed input rejections. Keep server configuration, transport and provider failures distinct. Test rejection, duplicate, unavailable provider and successful double opt-in without sending live mail.

## 3. Intermittent CMS reads during page rendering (E3, E4, E7, E8, E10, E11, E14, E17–E20)

**Production.** E3 contained 85 catalogue 502s and 100 HTTP 500s across layout (38), measures (34), pages (9), news (8), blocks (5), ratings (3), articles (2) and tours (1). Including E7 gives 189 failed public requests in 38 bursts separated by more than one second. Of these, 161 had another same-route failure within 100 ms. There were also 25,681 successful catalogue reads. The [catalogue handler](../src/frontend/server/api/public/catalogs.get.ts) maps every exception to 502. The incident revision lacks enough diagnostics to distinguish a rejected fetch from decoding or validation failures.

All 189 had the generic user-agent classification. The edge totals above leave no separate wave of public API 5xx responses. Server-rendered pages can still return 200 with missing content. At 17:25:47 and 20:33:27, pairs of block 500s immediately preceded failed slug-page and homepage loads. The two application errors (E14) each followed an unclassified `NUXT_E1001` row by about 1 ms. Nuxt 4.6.4 emits this when a composable cannot find the Nuxt instance. The likely secondary failure is the [server reporter](../src/frontend/plugins/security-logging.server.ts) calling `useRequestEvent()` in the async catch path before falling back to system logging.

**Observable impact.** Three of 2,880 production homepage probes timed out at ten seconds. Caddy recorded a median seven frontend requests per active minute.

| UTC minute | Frontend requests | Client disconnects (499) | Public API failures |
| ---------- | ----------------: | -----------------------: | ------------------: |
| 14:15      |               179 |                      155 |                   5 |
| 15:22      |                89 |                       63 |                   5 |
| 17:50      |               105 |                       83 |                   5 |

Only 44 of 189 failures occurred in minutes with at least 100 frontend requests. High traffic alone is insufficient to explain the rest. Directus item reads logged 193,912 HTTP 200s and no 5xx. The only item 403 was anonymous at 22:31, outside the bursts.

**Staging.** E4 counted 33 upstream 503 diagnostics plus 21 final failures from 21 request IDs. Seventeen IDs link both layers. The [news handler](../src/frontend/server/api/public/news.get.ts) starts five CMS reads concurrently, so a single request can generate several diagnostics.

| Route      | CMS 503 records | Final Nuxt failures |
| ---------- | --------------: | ------------------: |
| News       |              22 |            10 × 500 |
| Catalogues |               9 |             9 × 502 |
| Measures   |               2 |             2 × 500 |

These occurred in seven bursts from 14:15 to 22:04 on `d6abd237`. The nine catalogue reads returned upstream 503 before validation. E8 and E11 include a page 502 logged twice at 14:15:07, matching the only empty staging frontend 502. The other E8 row was a translation read 503 at 14:18:58, bringing the staging total across routes to 34 upstream 503s. All 2,880 staging homepage probes passed.

**Most likely mechanism.** Directus 11.17.4 can reject requests under pressure before the request logger runs. None of the 34 staging CMS 503s carried an upstream ID. The staging Directus completion stream contained no 5xx. After the new pressure observer went live, the rest of the window had 724 successful catalogue reads and 693 successful news reads. **After the window**, at 06:20:03 on 15 December three explicit pressure rejections coincided with two failed measures requests and one news failure. At 10:05:02 a rejection preceded a translation 503 by 34 ms. This strengthens the pressure hypothesis for staging. The historical production cause remains unconfirmed.

**Proposed fixes**

1. Reuse staging's catalogue coalescing, lightweight liveness, decode diagnostics and pressure observer. Keep the pressure limiter enabled. Extend coverage to the secondary measures lookup in [readPublicItems](../src/frontend/server/utils/publicItems.ts), which creates a client without the event. Four news failures lack joined upstream diagnostics. Add parent render and attempt correlation, bound retries at one layer, and distinguish temporary unavailability from bad data. Avoid sharing authenticated or preview reads.
2. Use a context-safe lookup in the SSR reporter. Test failed block loads with and without request context. Check visible page content, translation fallback, request multiplication and latency under concurrent renders, cancellations and simulated early 503s. Compare the next full window with production probes.
3. Investigate the 13 SLK PostgreSQL response-time warnings, one local-storage warning and eight image-transform warnings in E17. Measure expensive CMS reads before tuning. Identify unsupported or oversized source images and prepare appropriately sized variants.

## 4. Database and release events (E1, E12, E15, E16)

- **CampaignManager PostgreSQL, 15:41:22 and 16:15:31.** Host events recorded a container exec on the same PostgreSQL container 23 ms and 13 ms before the respective errors. The first was a metadata SELECT with a process number on both sides of `data_source_cache`, consistent with shell expansion of SQL dollar quotes. The second rejected a connection for the literal role `$POSTGRES_USER -d`. These strongly indicate malformed diagnostic commands. The logs do not establish the caller. There were 56 checkpoint starts and 56 completions. No shutdown or correlated application failures occurred at either time. Use properly quoted, parameterized read-only diagnostics. In the analyser, distinguish a failed connection from a service outage using readiness and application evidence.
- **CampaignManager restart.** At 17:26:03 four Apache client `ClosedSelectorException` records appeared during shutdown. PostgreSQL received a fast shutdown at 17:26:17 and was ready by 17:26:24. The outer gateway logged one extra empty 502 at 17:27:14, while the server began listening at 17:27:29 and web started at 17:27:39. Check graceful client shutdown and gateway readiness across replacement. The four policy-goal failures began nearly two hours later.
- **SLK staging.** At 22:19:45 the settings write response was lost and readback could not verify persistence. The release aborted without retrying the write. At 22:20:00 Knex could not acquire a connection during rollback, alongside a degraded dependency check. This followed the last E4 burst by over 15 minutes. The subsequent `7a0c06e7` isolated the write on a fresh connection and completed imports and verification. Retain the uncertain-write safeguard. Check the two earlier score initialization 403s at 14:07 and 14:08 separately if they recur.

## 5. Directus mail and client warnings (E9, E13, E18–E20)

- **Mail.** At 02:40:31 the SMTP check reported IPv6 unreachable and IPv4 connection refused. Directus returned a health 503 and its next check passed at 02:40:46. The relay connection counter reset between 02:39:55 and 02:40:55. At 03:00:10 the health command timed out, followed by SMTP 535 on authentication at 03:00:11. Mail readiness and Bulwark probes also failed at 03:00:07 and 03:00:05. Check scheduled relay and authentication maintenance, verify delivery counters and use staging's separate dependency probe. No failed user email or permanently invalid password was established.
- **Translations.** Of 36 production UI translation warnings, 34 occurred within one second of a public API failure. Missing UI translations can expose keys. Separately, ten E19 content-translation warnings and two municipality warnings indicate degraded translation lookup with original or partial content retained. Track lookup deadlines separately and test a last-known-good public locale fallback.
- **Browser.** E18 also contains 16 CSP reports and 41 client events, including 12 map rendering or density-source warnings, four nearby-municipality failures, three data API events, three news detail events and 19 generic runtime, Vue or application failures. E20 contains two staging application failures, two CSP reports and the translation warning. Add bounded diagnostic categories for the map stage and CSP directive before changing rendering or policy. The reports lack a common proven cause.

## 6. Coverage and analyser improvements

- The 104 staging Directus unclassified rows are eight 13-line update banners. Preserve the Directus version cap. The two production Nuxt rows are the context diagnostics discussed above.
- Staging Nuxt and Directus resume at 05:50:33 on 14 December after their previous records on 9 December at 19:04:45. Caddy was active and 100 staging homepage probes passed during the first 50 minutes. Treat that interval as a collection gap even though the digest called Nuxt complete.
- No staging CampaignManager rows appeared. The monitoring inventory does not establish a staging deployment. Confirm expected presence before alerting on silence.
- Report source freshness separately from parser coverage. Group parent and child observations, distinguish status-bearing HTTP failures from transport failures, and correlate gateway and application layers without retaining sensitive data. These analyser proposals belong to a separate repository.

## Follow-up after approval on 15 December

I checked the existing changes before implementing the remaining fixes on SLK's local `staging` branch. This section distinguishes the source changes from the incident revisions above. The following monitoring checks end at 11:01 UTC unless otherwise indicated.

| Area                          | Action and remaining work                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| CampaignManager               | Both relevant fixes are on `activity-flows` (`df4d3c44`, `62172ee8`). The remote has no `staging` branch and `main` does not contain those commits. The ten deployment tests pass locally. A separate production release and subsequent successful reads are visible in the [later check](#campaignmanager-recovery-check). No duplicate patch or configuration change is indicated by the latest trace.                                                                                                                                                                                                                                                                                                                                   |
| SLK gateway and data products | Reused the API fallback from `3f862dd3` and `73a07142`. An additional page fallback returns a short uncached 503 if maintenance fails after an upstream page error. The updated summary contract accepts all three live control responses above. No-data sections and detail pages omit charts and show a localized message. Malformed null aggregates still fail validation. Restore the production maintenance service separately.                                                                                                                                                                                                                                                                                                       |
| Public reads and translations | Reused the existing catalogue coalescing, CMS observer and lightweight liveness. Internal public reads through `useContentFetch` now carry a server-only parent ID and skip automatic retries during SSR. Secondary news reads use the same observation path. Observed CMS gateway failures can return 503. The reporter tolerates missing Nuxt context. Public UI dictionaries share a bounded request per locale, stay fresh for 15 seconds and can fall back for up to ten minutes. Production logged another 17 request failures at 500, 13 at 502, 33 unavailable UI dictionaries and three degraded content translation lookups. Four staging pressure rejections support keeping the pressure guard enabled. Compare after release. |
| Newsletter                    | List lookup and subscription now have separate diagnostics. A provider 400 or 422 on the subscription step yields generic localized guidance. Test fixtures cover provider failure, private lists, existing subscriptions and double opt-in. The original rejection reason remains unknown.                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Analyser                      | Separate unknown-role connection rejections from other PostgreSQL failures, report observed parent render counts separately from request IDs, identify CMS dependency events, and label known banners and Nuxt context errors. Check regular SLK stream activity at both ends of the window. Interior gaps still need independent monitoring.                                                                                                                                                                                                                                                                                                                                                                                              |

### CampaignManager recovery check

A later monitoring check through 12:50 UTC found a separate production
release of `ea77498337df`. Server and web started at 11:19:16 and 11:19:48.
There were no further selector errors in the checked interval.

At 12:47:06–09, one authenticated policy-goals trace completed all four
requests to `directus.stadt-land-klima.de` with HTTP 200, including the
response bodies. The path fingerprints match the catalogue, measures,
articles and ratings. The catalogue took 1,979 ms. No failure was logged
for this request. A gateway GET ended at 12:47:09.803 with HTTP 200, 75 ms
after the last body completed. The gateway omits paths and successful
ordinary GETs do not produce a server completion record, so this is a timing
match only. Monitor further refreshes and check municipality lookup separately.
This investigation did not deploy or reconfigure CampaignManager.

### Analyser deployment verification

The analyser staging checkout and running gateway on `data2` both match
`6a6d7024a89e2d24d1690cba2bf9901ef35e1b2a`. The timer is active.
A local-analysis preview of this closed window showed 21 staging public
request failures and 33 dependency observations on 17 request IDs. Both
canonical SLK staging streams reported a quiet start. All ten source scans
reported zero unclassified rows. The four CampaignManager requests show
the policy-goals route, and the unknown-role event no longer leads the report
as a critical failure. The preview left the original evidence and delivery
history intact. Evidence references above refer to the original digest.

### Additional findings and decisions

- **Staging history recovered separately.** [The archive](CENTRAL_LOGGING.md#staging-collection-alarms) covers 05:00:00 to 05:50:33 on 14 December with 2,261 Nuxt and 4,556 Directus records. All are info level, with 6,816 HTTP 200s and one record without status. This closes the structured evidence gap for manual review. Preserve the canonical stream warning and avoid importing duplicates. The previous day's [recovery notes](LOG_ANALYSIS_2026-12-14.md#staging-log-recovery) confirm that CampaignManager was absent on the staging host.
- **Data services require operator attention.** In addition to the failed pipeline checks, all 2,880 probes of `https://data.stadt-land-klima.de/` returned 400. A separate GET from the monitoring host reproduced 400. Confirm whether that root URL should serve traffic or the monitor needs a different target. At 10:59 UTC the pipeline still reported 11 degraded products out of 21. Investigate publication deadlines separately. These probes cannot establish the cause of an individual historical collection request.
- **Mail warrants investigation.** Production logged SMTP authentication failures on each of 11–15 December at 03:00:09–15 UTC. The relay counted one authentication failure and 48 successes in ten minutes ending at 03:05 on the 15th. The mail and Bulwark probes also dipped. The daily relay-wide counters increased by 58 started and 58 completed delivery attempts. These counters do not confirm individual delivery. The [mail check](MAIL_MONITORING.md) was healthy at 10:59. Compare directory and relay maintenance schedules, authentication logs and message-specific delivery outcomes before changing credentials.
- **Directus warnings have two distinct effects.** The 13 database warnings use a 150 ms threshold, with seven in the three minutes containing failed homepage probes. Four more occurred at 08:20 and 09:35 on the 15th. The single local storage warning used 750 ms. Profile pool waits and read latency during bursts. The eight image warnings and two more at 09:52 each preceded an authenticated asset GET returning 400 by 2–58 ms. These are one-to-one timing matches within 100 ms. The records omit the asset ID. Identify the source through an authorized editor reproduction and prepare a supported variant before changing limits.
- **Browser reports need narrower diagnostics.** The 16 production CSP log entries count 28 reports, with four more in three entries after the window. The endpoint emits a total and discards individual directives. Another 13 runtime events followed the 15 overnight. Browser events are rate limited and cannot establish affected user counts. No further map failures were observed in the follow-up sample. Capture only fixed directive and failure categories, then reproduce before changing CSP or rendering behavior.
- **Release events need monitoring.** No new selector errors appeared in the follow-up. Check request draining and gateway readiness during the next CampaignManager replacement. The staging Directus import succeeded after `7a0c06e7`. Keep that fix and the uncertain-write safeguard. The PostgreSQL command errors have no matching tracked command to patch.

### Local SLK verification

All 39 Linux readiness checks passed, including 35 live development steps
and 18 pinned-image regressions. The private report is
`.reports/checks/2026-12-15T13-14-13-367Z-uNpMtC/report.json` in the
`staging` checkout. The development build now prebundles the CMS HTML
parser and serializer after a late Vite reload interrupted the search test.
The unchanged test passed independently and in the full suite. The image
uses the shared dependency fix in `c6a50eca` and keeps Directus at 11.17.4.

Additional Chromium checks at 390 and 1440 pixels in light and dark modes
with reduced motion exercised the detail page's no-data state and keyboard
newsletter submission against controlled responses. No live subscription
was sent. These checks do not establish production recovery or cover every
chart variant. These checks preceded the staging release selection below.

### Release selection and follow-up through 14:35 UTC

StadtLandZahl and SMTP work is deferred. This staging release excludes the
earlier local no-data changes. The newsletter change handles provider HTTP
responses without changing mail transport. The deployment branch rules are
in [AGENTS.md](../AGENTS.md).

Four more Directus pressure rejections occurred on staging. Three at 13:39:03
coincided with two failed measures requests and one failed news request,
repeating the 06:20:03 pattern. One at 13:53:18 lacks that same pattern.
Among labelled staging reads since the original window began, the CMS logged
6,125 catalogue reads and 3,818 measures reads with 95th percentiles of
223 and 274 ms. The public handlers now share only concurrent identical
published reads. Each response is isolated before translation. The pressure
hook samples the connection queue without a new query. Check recurrence and
queue depth before attributing pressure to PostgreSQL or changing limits.

Staging had two anonymous HTTP 400 asset reads. Production had ten authenticated
ones across the same extended interval. The historical warnings give no asset
identifier. A read-only staging check found a local 800 × 284 PNG with no
stored dimensions referenced by ten unpublished articles and a tour cover.
A 240-pixel resize of this public-folder PNG returned 400 on staging before
the release. The pinned
service now verifies bounded PNG metadata on demand. Two 6,720 × 4,480 JPEGs
and one 8,192 × 5,464 JPEG exceed the 6,000-pixel source limit and remain
ineligible. No file or database record was edited. Use a smaller source for
any confirmed oversized reference. The inventory cannot identify the original
failed requests.

Browser telemetry now separates fixed error classes and CSP directives.
The historical data cannot identify a faulty script or justify relaxing CSP.
Compare the next window and reproduce affected cases using those labels.
The analyser recognizes the two latency warning formats, old and new image
refusals and the bounded browser labels without forwarding identifiers.
The running gateway and release metadata on `data2` matched
`7291ec879bc2701277c3d9d975556b379fe328ed`. The timer was active and
a preview of the same window had zero unclassified rows in all ten scans.

### Separate CampaignManager capacity incident on 15 December

From 12:53:40 to 12:55:32 UTC production PostgreSQL refused 597 connections,
410 because only privileged slots remained and 187 because it had reached
the client limit. These failures differ from the earlier unknown-role event.
During 12:52–12:58, the server logged 1,640 tile-service lines and 67 warnings
from the persistent OpenStreetMap tile cache. The gateway logged 1,154
client disconnects and one 503. These are counts of observations. Cancellations
alone cannot identify failed user actions. No further PostgreSQL fatal records
appeared through 14:54 UTC. Check concurrency and cancellation at the tile
cache before changing database limits. CampaignManager has no staging target.

### Release checks on 15 December

The first staging import stopped when the board and treasurer had distinct
public addresses. Both containers reverted to the previous healthy version.
The importer in `5f243eb7` keeps the board address primary and adds the
treasurer address with the previous team label. The staging database and
public team API at `1cbd10c9` matched both addresses, the label and all eight
tasks. The approved Caddy fragment passed validation and its active configuration
contained the fallback marker after reload.

The same staging PNG probe changed from HTTP 400 to 200 but still returned
800 × 284 pixels. Directus resolved the preset without a resize before the
source dimensions were available. The follow-up resolves missing PNG dimensions
before computing a resize and its derivative key. The pinned-image test now
checks output pixels, including 240 × 85 for this request, and rejection of
oversized images even when an existing derivative has the requested width.

CampaignManager `main` at `4bcd3875` limits shared tile work to eight operations
per server, serializes duplicate fills and writes cache entries atomically.
All 24 applicable Linux checks passed, including competing PostgreSQL writes.
This work did not deploy CampaignManager. Monitoring found no further
PostgreSQL fatal records or web 5xx from 12:56 through 18:30 UTC, before
any deployment of this fix. The timing supports tile traffic as a contributor
without establishing that it used all available connections.

Follow the [overnight workflow](OVERNIGHT_LOG_ANALYSIS.md) for approval and verification.
