# Overnight log investigation, 20–21 December 2026

The original report covers production and staging from 20 December at 05:00 inclusive to 21 December at 05:00 exclusive, UTC. I checked all 21 stored groups against VictoriaLogs, VictoriaMetrics and the service revisions. Counts below describe requests or log records. They cannot establish how many people were affected.

SLK production ran `936997ca`. Staging started the window on `484dc776`, served the new homepage on `5748aaae` from 18:32 and ended on `0345fee0`. The branch comparison uses `442aff05`. CampaignManager production moved from `c7b0a1c0` to `a76043d8` and then `d62cefe1`. Its repository has no staging branch. The staging host forwarded SLK logs and had no CampaignManager service account or active CampaignManager source.

## Directus and page failures (E1–E6, E8, E10, E14, E16–E18)

Production logged 171 failed public API requests across 104 parent renders, and 23 failed page requests. Twenty of those page IDs appear as parents of failed API reads. Vue errors, two block load errors and CMS diagnostics can describe the same request. Of 194 request failures, 192 occurred within one second of a pressure rejection. All eight staging API failures were within 100 ms of a rejection. These are timing matches because the pressure middleware runs before the Directus request logger.

The pinned Directus limiter checks event-loop utilization and delay. The effective thresholds were 99% and 500 ms. Pending pool acquisitions were zero in 148 of 191 production rejections and all 15 staging rejections. Production peaked at 31 pending with a configured pool maximum of 10 connections. Staging had a maximum of 50. The samples do not reveal which threshold fired or establish persistent pool exhaustion. One unclassified production Directus row was an authentication stack fragment at 13:28:08.

- The lighter homepage already on staging returned 1,276 successes from 18:32 through window end. Site layout still returned 503 at 18:38. Production had four failed homepage probes in 2,880 attempts, including two without an HTTP status. All 20 staging probe failures were 503s during releases.
- [Public catalogue reads](../src/frontend/server/utils/municipalityPageData.ts) now share the same in-flight query across six more public endpoints. This leaves preview reads and subsequent publication checks isolated. Request context and [resource labels](../src/frontend/shared/publicCmsLog.ts) let the existing error handler recognize temporary upstream failures on additional routes. The municipality page preserves a 503.
- Production recorded 110 degraded content translations including municipality pages. Only 60 occurred within 30 seconds of pressure. Source text remains available. Check translation lookup latency independently before tuning deadlines.

## Nearby municipalities and maps (E2, E3, E7, E9, E13, E18, E19)

Five staging carousel type errors between 18:39:59 and 18:40:28 followed aborted proxy requests within 304 ms. The timing is compatible with navigation. [Nearby cards](../src/frontend/composables/useNearbyMunicipalities.ts) now request one batch for the selected catalogue, discard obsolete results and keep statistics links available on partial failure.

Of 16 ten-second collection timeouts, six production request IDs ended in client disconnects. Five requests in each environment returned 504. The staging burst lasted from 20:09:49 to 20:10:03. The operation was unavailable in the retained records. New diagnostics distinguish summary, items, timeseries, overview, render, histogram and tile operations without retaining query values or unreviewed names. [Shared tile requests](../src/frontend/server/utils/mapTileCache.ts) now honor each waiting caller's deadline. This addresses an independent code defect. The historical timeouts may involve other operations.

All 2,880 StadtLandZahl pipeline health probes failed. Investigate product availability with the upstream operator separately. The collection logs also included 91 production 404s, consistent with the number of bike-and-ride summary and item misses on the upstream. No shared IDs establish a one-to-one match.

## Gateway assets outside the digest

Production returned 702 asset 502s. The 07:04 minute had 569 in 4,940 asset requests and the 03:41 minute had 133 in 4,276. Staging returned four during its second release. The gateway retained neither bundle type nor failure source. [Caddy](../caddy/application.caddy) now distinguishes script, style, font and other assets and separates gateway failures from upstream 5xx responses. Delivery limits and retry policy stay unchanged. Compare the next busy minutes by type, failure source, duration and probe results before changing delivery.

## Other services and warnings (E11, E12, E15, E18–E21)

- The production CampaignManager research POST at 13:45:21 took 101.5 seconds. Its audit correlation joins 15 successful Mistral calls and one 10.1-second transport failure immediately before the 502. The exact transport cause is unavailable. Six unclassified warnings came from research and search code during that request. Avoid automatically replaying a research POST.
- Three closed-selector exceptions at 17:01:43, eight web shutdown/startup warnings, a GET 502 at 22:25:48 and 12 additional outer gateway 502s align with service replacement. Successful responses resumed at 17:02:42 and 22:26:41. Check graceful shutdown and readiness separately in CampaignManager. The database had 141 checkpoint starts including shutdowns and 141 completions.
- Staging recorded nine slow database checks and a PDF compiler warning at 21:34:11. Four PDF requests returned 200 within the surrounding eight seconds. Compiler stderr alone does not establish a failed download.
- Staging classified 26 style and two script CSP batches as inline. Production lacked source categories. Reproduce affected pages and browser extensions before changing policy. The remaining renderer, browser and access warnings provide no basis for wider permissions or relaxed CSP.

## Follow-up

After an authorized release, compare failed parent renders, public 500/502/503 responses, rejection samples, requests per carousel and collection 504s per operation over another full day. Separate deployment intervals and browser cancellations. Verify the gateway configuration was rolled out before relying on its new fields.
