# Measuring public page loads

Use a disposable local development CMS and a pair of optimized Nuxt builds pointed at the same services. Keep Directus on 11.17.4. Use local-only test keys for editor sessions, candidate sessions and ALTCHA. Keep credentials outside the reports. Confirm CMS content, the local data fixture and Redis work on **both** builds before measuring. A successful HTML response alone cannot establish that the screen loaded.

The following commands run from the project root on the development VM. Reserve port 8580 for the original build and 8080 for the changed build. The optional second origin enables an alternating comparison. Omit it for a single build. On other Linux machines where the VM guard is absent, use the test runner directly.

```bash
mkdir -p .reports/page-performance
SLK_PERF_COMPARE=http://127.0.0.1:8080 SLK_PERF_ROUNDS=3 \
  ~/.local/bin/with-build-budget bin/test_suite/node_modules/.bin/tsx \
  bin/test_suite/src/pagePerformance.ts http://127.0.0.1:8580 \
  > .reports/page-performance/desktop.jsonl
SLK_PERF_COMPARE=http://127.0.0.1:8080 SLK_PERF_ROUNDS=3 SLK_PERF_MOBILE=1 \
  ~/.local/bin/with-build-budget bin/test_suite/node_modules/.bin/tsx \
  bin/test_suite/src/pagePerformance.ts http://127.0.0.1:8580 \
  > .reports/page-performance/mobile.jsonl
```

All landing pages come from [the public route catalogue](../src/frontend/shared/publicRoutes.ts). Add public detail paths as separate trailing arguments after the first origin. Use published fixture slugs for CMS content, municipalities, measures, news, events, series, projects, tours and stops, jobs, regional pages and election flows. Never pass a private or candidate access link. Check redirect-only routes separately without following the redirects. The legacy empty sector index has no content marker.

The [runner](../bin/test_suite/src/pagePerformance.ts) visits one path at a time in a fresh Chromium context. It switches build order every round. Desktop uses 1440 × 1000. Mobile uses 390 × 844, touch and a threefold CPU slowdown in Chromium. This measures a narrow browser on the same machine. Native hardware performance and mobile network latency require separate checks.

## Reading the results

Each line is a separate JSON record, so interrupted measurements remain available. A failed navigation, hydration timeout, empty main content, browser exception, hydration mismatch or failed public API response gives a nonzero exit. Inspect the other HTTP failures too, including optional map services. A baseline failure is still recorded if the new version fixed it. Compare only matching successful visits and report missing results separately.

- Times are milliseconds after navigation. `ttfb` is the response start and `ready` is the first observed end of Nuxt hydration.
- `fcp` and `lcp` track first contentful paint and the latest observed largest contentful paint. The observation window ends 500 ms after hydration. Late paints and subsequent interactions can change the final figure.
- `shift` sums layout movement without recent input over that window. It does not use session windows. `longestTask` is the largest observed long task, or zero when none was observed.
- Body sizes are decoded bytes. `catalogs` is the number of browser catalogue requests and `mainChars` helps detect missing content. Compare content and screenshots as well as timings.
- Keep error logs, medians and the independent checks of keyboard navigation, history, themes, reduced motion and same-document transitions with the report. Machine-specific timing thresholds are unsuitable as CI gates.
