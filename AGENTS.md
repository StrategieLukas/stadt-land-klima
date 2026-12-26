# Stadt-Land-Klima — Agent Instructions

## Project overview

Nuxt 4 frontend + Directus CMS backend, running in rootless Podman with Caddy.
Code language and variables always favour english language.
---

## Mandatory outbound email safeguard

**Every application email must go through the guarded Directus mailer.**
Use Directus `MailService` or a Directus mail flow, including for Nuxt, jobs,
invitations, password resets and newsletter confirmations. Never add a standalone
SMTP client, sendmail command, provider delivery API, or subscription call that
triggers an external provider to send mail. Never accept a delivery mode, SMTP
envelope or simulation destination from a caller, database record or template.

Keep `SMTP_SEND_MODE=simulated` outside production. Preserve the final envelope
check in `podman/directus/security-patches/mail-patches.ts`. Only the
single mailbox in the private Directus setting `SMTP_SIMULATED_MAIL_ADDRESS`
may receive simulated email. Keep the original To, Cc, Bcc, body and files
inside the attached `original.eml`. **Never send
test messages to verify this safeguard**, even to the staging mailbox. Use
network-disabled, in-memory transport tests and mocked providers. Treat rendered
mail and activation links as secrets. See [outbound email](README.md#outbound-email).

## Overnight log analysis

For “perform overnight log analysis fixes” or similar requests, follow the [overnight log analysis workflow](docs/OVERNIGHT_LOG_ANALYSIS.md) across SLK and `~/IdeaProjects/CampaignManager`. Verify findings on the monitoring server and present proposed fixes for the user's response before implementing them.

## Design memory

Read [Design guidelines](docs/DESIGN_GUIDELINES.md) before changing frontend appearance or interaction, including shared CSS, themes, overlays, navigation, buttons, cards, charts, spacing and typography. The current design is deliberate; the guidelines record details restored or refined in commits `8ee4e4aa` and `4a62c3e3`. Preserve them during refactors and unrelated fixes. Change a recorded decision only when the user's request calls for that change, and update the guidelines and feature inventory together.

In particular:

- Search and shared modal backdrops must leave the underlying site visible in both themes. Preserve 50% backdrop color alpha; never replace the dark-theme translucent mix with an opaque `--slk-backdrop` fill. Navigation temporarily hides search results while retaining the tint, query and results.
- Keep semantic badge foreground/background pairs, subdued colored dark rating surfaces, readable labels and theme-specific logo artwork. Do not flatten all dark-mode surfaces into one color or apply blanket image inversion.
- Preserve the shared page gutters, compact header/search geometry, full-width timeline background with aligned compact links, flat job/election panels, municipality action boxes and compact organisation avatars. Component-specific exceptions in the guidelines are intentional.
- Keep CanonicalButton's shared filled/outline styling, icon dividers, wrapped labels, hover and keyboard-focus behavior; use supported props instead of local CSS overrides.

Check relevant appearance changes in light/dark themes and narrow/desktop layouts, including keyboard focus and reduced motion when interactions change. Existing tests cover only part of the design; consult the coverage references in the guidelines and `FEATURES.md`, and report visual checks that remain unverified.

Preserve already displayed content while its replacement loads. For tour station changes, keep the previous decoded postcards visible in their current position until the active station's replacement set is ready, then swap it atomically without a blank interval or loading animation. Late downloads for an earlier station must never replace the current station's postcards. See the loading-stability rules in the design guidelines.

## Directus schema & permissions workflow

All Directus configuration is **code-first**: the source of truth lives in YAML files under `src/directus/`. Changes are applied with `./bin/slk cms import`, which runs `src/directus/cli/import-all.sh` inside the Directus container. **Never make manual DB edits to replace what a YAML + import can do.**

### Applying changes

```bash
./bin/slk cms import --env development
```

> Run it from the repository root. On a development host with Podman older than 5.4, add `--unsafe-skip-podman-version-check` (see [the override instructions](PODMAN.md#unsafe-development-version-override)).

### Adding a new collection field

Create `src/directus/schema/fields/<collection>.<field>.yaml`. Follow the exact format of existing files — both `meta:` and `schema:` blocks are required.

**Primary key gotcha:** If the table already exists, check `\d <table>` in psql to confirm the `id` type (UUID vs integer). The YAML `type` / `data_type` / `has_auto_increment` / `special` must match the actual DB column or the import will fail with:

```
alter table "<table>" alter column "id" drop not null — column "id" is in a primary key
```

**Role-based field conditions:** role IDs differ between databases. In a field's `meta.conditions`, write roles as `$ROLE:<name>` (for example `role: { _in: ["$ROLE:LokalteamMitglied"] }`), never as UUIDs. The importer resolves the names; `roleReferences.test.ts` rejects UUIDs.

### Adding / changing permissions

The frontend reads public website data through Nuxt `/api/public/*` routes. Server-side CMS requests use the **private Frontend-Server identity** (`src/directus/policies/Frontend-Server.yaml`); never serialize that credential into public runtime configuration or use it in browser SDK code. `Frontend-Public` is the minimal asset identity, and `Frontend-Preview` is an isolated server-only preview verifier. Editor requests use personal authorization behind opaque HttpOnly website sessions.

**Never change `src/directus/roles/public.yaml` or public-role permissions.** For a new website collection, add the minimum fields and publication/ownership filters to the private service policy, expose an explicit checked DTO in a Nuxt route, then run `./bin/slk cms import`. Inspect existing routes before adding access; do not blindly grant `*` fields. The legacy Frontend identity exists for coordinated retirement, not new browser integration.

### Custom interface extensions

Grouped interfaces live in `src/directus/extensions/custom-slk-interfaces/src/<name>/`.

From the repository root, install once after checkout or lockfile changes and rebuild after editing an interface.

```bash
npm ci --prefix src/directus/extensions --ignore-scripts
npm --prefix src/directus/extensions run build --workspace custom-slk-interfaces
```

Then restart Directus to pick up the rebuilt bundle.

```bash
./bin/slk stack restart --env development directus
```

Extensions use **Directus CSS theme variables** (not hardcoded hex) so they render correctly in both light and dark mode:

| Purpose                 | Variable                                 |
| ----------------------- | ---------------------------------------- |
| Page background         | `var(--theme--background)`               |
| Subdued background      | `var(--theme--background-subdued)`       |
| Body text               | `var(--theme--foreground)`               |
| Subdued text            | `var(--theme--foreground-subdued)`       |
| Border                  | `var(--theme--border-color)`             |
| Primary accent          | `var(--theme--primary)`                  |
| Primary background tint | `var(--theme--primary-background)`       |
| Border radius           | `var(--theme--border-radius)`            |
| Font family             | `var(--theme--fonts--sans--font-family)` |

---

## Frontend data fetching

- Browser components use the checked Nuxt API routes, for example `useFetch('/api/public/...')` or `$fetch('/api/public/...')`.
- Server routes use `createDirectusServerClient()` / `createTypedDirectusServerClient()` and the Directus SDK, followed by checked response schemas and explicit public DTOs.
- `src/frontend/plugins/directus.client.ts` exposes translations/locale, not a browser CMS client or bearer token. The server plugin handles server-only data.
- On empty data/403, inspect the server endpoint contract, the private service policy and publication/ownership filters. Apply YAML changes through the importer. Never add public permissions as a shortcut.

---

## blökkli block integration

Block components live in `src/frontend/components/Blokkli/<Name>/index.vue`. The adapter is `src/frontend/app/blokkli.editAdapter.ts`.

### Adding a new block — all 7 steps are required

**1. Component file** — `src/frontend/components/Blokkli/<Name>/index.vue`

**2. `defineBlokkli()` + `defineProps`**

- `bundle` must match the adapter key exactly.
- `mockProps` must use explicit `return`: `mockProps: () => { return { ... } }` — arrow shorthand `() => ({...})` breaks the static regex parser.
- `editTitle` receives the root DOM element: `el.textContent?.trim()`.

**3. `getPropsForNewBlock(bundle)` in adapter** — add a `case` returning the correct initial props. **Field names must exactly match `defineProps`** — a typo causes a silent mismatch.

**4. `NESTED_FIELD_KEYS` in adapter** — if the block has a `FieldListItem[]` prop (nested blocks), add the prop name here. Required for `findBlock`, `findParentList`, `addNewBlock`, `collectOptions`, and `moveBlockInTree` to traverse into it.

**5. `NESTED_FIELD_MAP` + `getFieldConfig()`** — add `bundle: ['fieldName']` to `NESTED_FIELD_MAP` in `mapState()`, and a `FieldConfig` entry in `getFieldConfig()` with `entityType: 'block'`, `entityBundle`, `name`, and `allowedBundles`.

**6. `getEditableFieldConfig()`** — every field marked `v-blokkli-editable:fieldName` needs a matching entry here. Without it the directive renders but inline editing is never activated. Use `type: 'markup'` for HTML, `type: 'plain'` for plain text.

**7. Checked persistence model** — register the bundle and its actual text/nested props in `src/frontend/shared/editorBlocks.ts`. Keep `BLOCK_DEFINITIONS`, component props, defaults and adapter field configuration aligned. `npm run test:boundaries` from `bin/test_suite` checks this registration against every maintained component. Unsupported or malformed persisted bundles are refused without truncating the draft.

### `v-blokkli-editable` requirements

- The editable element must be a **descendant** of the block root (never the root itself — `querySelector` does not match the element itself).
- Use `v-text="props.field"` (not `{{ }}`).
- Must **not** have `pointer-events: none` — the editor attaches click handlers. If a parent sets it, add `pointer-events: auto` on the editable element itself.
- A matching entry in `getEditableFieldConfig()` is required (step 6).

### `BlokkliField` is a multi-root fragment

Its `$el` is a Vue comment node, not an HTMLElement. To get the rendered DOM:

- Put `ref` on a **wrapper element** around `<BlokkliField>`.
- Access the container via `wrapper.firstElementChild`.

---

Ensure you obey common coding standards and do not reinvent the wheel for every new task.
DO NOT update Directus beyond 11.17.4

## Key rules before implementing

1. See src/frontend/tailwind.config.js for common colors and "Styleguide mobil"
2. See src/frontend/plugins/directus.client.ts for the client config
3. Check any existing page for how directus requests are done properly in this version
4. Use DaisyUI components for new designs where possible
5. For notes on deployment and config, you can see README.md
6. Register new Directus extensions in the private `src/directus/extensions` npm workspace. Declare dependencies in each member and keep a single lockfile and all overrides in the workspace root. Follow [the extension build instructions](docs/CHECKS.md#building-directus-extensions).
7. Reuse existing Vue-components where possible (/frontend/components)
8. IMPORTANT: Always verify if changes to the frontend actually work by doing curl requests to localhost:8080
9. The frontend automatically hot-reloads when changes are made, no need to restart containers.
10. Do not edit public-role permissions. Website read permissions belong to `src/directus/policies/Frontend-Server.yaml` and checked Nuxt DTOs.
11. Extensions and the CLI script are to be written in Typescript only. Avoid nonsense interfaces for only a single primitive field.
12. Elsewhere prefer typescript for all new implementations, unless it would be significant effort or would cause interop problems.
13. Use the user's requested branch or an existing task or PR branch. For independent changes, fetch `origin/staging` and create a descriptive working branch from it. Keep unrelated work separate. Use meaningful commit messages. In checkouts whose root folder name contains `agent`, squash only your own unpublished commits.
14. After the required checks, automatically commit the task changes, push to the matching branch on `origin` and create or update its GitHub pull request. This includes `staging` and requires no separate confirmation. Only pushes to `main` require explicit user permission, including in agent worktrees. Respect requests to keep work local or defer publication. Never force-push shared history. Merging and deploying require separate authorization.
15. DO NOT write plain text into the frontend. Instead, create translation keys and corresponding translations for german, english and italian.
16. In German user-facing text and translations, use proper German characters (`ä`, `ö`, `ü`, `ß`) instead of ASCII transliterations (`ae`, `oe`, `ue`, `ss`). Keep ASCII transliterations only for stable identifiers, enum values, slugs, emails, URLs, or other machine-facing keys.
17. Use `CanonicalButton` for prominent action buttons and links in frontend pages. Keep native buttons or existing filter pills for form submission, tabs, filters, map controls, and other compact controls whose interaction needs a different shape. Do not create one-off decorative call-to-action button styles.
18. The brand green is `#AFCA0B` (`light-green` in `src/frontend/tailwind.config.js`). Use this token when a design calls for the brand green; `ff-green` (`#1da64a`) is a different green.
19. In hard-coded page heroes, use `CanonicalButton` for action links, give each button a relevant icon, and match its background color to the hero heading color.
20. Preserve the shared CSS styling of `CanonicalButton`. Do not override its corners, borders, shadows, colors, or interaction effects on individual instances or through container CSS. Use the component's supported props for customization; apply retro box styling to the surrounding container.
21. Security is key: Check for outdated/vulnerable dependencies, and check the current diff (review your own work) for potential security misconfigurations or technical attack surfaces. Inform the user when in doubt.

## Feature inventory maintenance

FEATURES.md is the canonical inventory of application functionality and its regression coverage. Review and update it in the same change for every code, configuration, schema, permission, route, endpoint, extension, integration, workflow, or user-facing behavior change. Add rows for new functionality, remove or mark retired functionality, and keep implementation paths and exact test-flow references current. Every row must state whether it has targeted automated coverage, manual-only coverage, partial coverage, or no dedicated automated test; do not claim coverage merely because a page loads incidentally.

When creating, changing, moving, or retiring a page, review and update its
coverage in `/sitemap.xml` in the same change. The sitemap is generated by
[the Nuxt sitemap route](src/frontend/server/routes/sitemap.xml.get.ts) from
the public route catalogue and published content. Update the source that owns
the URL and verify the served XML, including pages that are discovered
automatically. Include only canonical, public, indexable URLs.

## Project structure:

1. src/frontend - contains a NuxtJS/Vue/DaisyUI/Blokkli frontend
2. src/directus - contains exports of the current directus config in .yaml files using the import/export scripts from src/directus/cli
3. src/directus/extensions - shared npm workspace for the custom extensions. Compile with `./bin/slk extensions build`.

Keep Directus YAML files alphabetically ordered and use the importer command above
with the correct target Compose profile/host storage overlay.

## Text

1. Ensure displayed text uses the proper symbols for the language, i.e. German uses proper Umlauts for ä ö ü ß and not ae/oe/ue/ss
2. When gendered German text is used, prefer ":" over "*" as separator.
3. Every Directus `string` or `text` field must set `meta.options.trim: true` whenever its interface exposes the trim option. The standard `input`, `input-multiline`, and custom `auto-slug` interfaces support it. Verify support before setting the option; do not add ignored options to interfaces that do not expose trimming.
4. Address users consistently with the informal German `du` form in user-facing text and translations. Content sent to candidates or parties—including access-token pages and related emails—must use the formal `Sie` form instead.

## Project decisions

[PROJECT_DECISIONS.md](PROJECT_DECISIONS.md) is the canonical architecture,
security, role, version and maintenance record. Keep strict TypeScript enforcement
without a diagnostic baseline, the Directus 11.17.4 cap, optional platform bindings
and the Blökkli virtual-file integration. Review it before changing these boundaries.

## Rate limiting

All API endpoints that write data (POST/PUT/PATCH/DELETE) or perform expensive operations must be rate limited. The configuration is centralized in `src/frontend/server/utils/rateLimitConfig.ts`.

**When adding a new API endpoint:**

1. Add a rate limit entry to `RATE_LIMIT_CONFIG` in `rateLimitConfig.ts`
2. Call `rateLimit(event, 'your-key')` at the start of the endpoint handler
3. Write endpoints use `max: 5, windowSeconds: 60`; expensive read endpoints use `max: 10`
4. Simple cached reads may skip rate limiting

See [resource hardening](PROJECT_DECISIONS.md#pinned-directus-and-dependency-security) for context. The rate limiter uses Redis sorted sets with per-IP sliding windows.

## Checks

Linux is the supported build, test and deployment environment. Native Windows
and macOS checks are optional portability checks. A Windows-only advisory is
out of scope for Linux readiness once its affected execution path and exact
package and advisory are verified and recorded in
[Project decisions](PROJECT_DECISIONS.md#linux-only-advisory-disposition).
Keep raw audit findings and exit statuses intact.

Own recoverable check failures through resolution. Routine fixes needed for the
required checks are part of the task, including failures that predate the change.
Diagnose the cause, apply the fix and rerun the affected checks before reporting
a blocker. Reassess expired advisory reviews by checking current upstream fixes,
applying compatible fixes, rerunning the supported runtime controls and renewing
only dispositions backed by current evidence. Ask the user only when the
remaining fix requires a product or security decision, additional authorization,
or access to an unavailable environment or credential.

1. Match verification to the task. Read-only investigations use targeted evidence and need no readiness run unless validation is requested or necessary to answer the question. Documentation-only changes use the scoped formatting, diff and link checks in [documentation-only validation](docs/CHECKS.md#documentation-only-validation), including before a documentation-only push. Inspect the entire unpublished change range against the destination branch, not just the last commit; mixed or uncertain changes require the full path. Code, configuration, schema, permissions, translations, assets, dependencies and executable workflow changes require `./bin/slk check ready` from the repository root and completion before finishing or pushing. Fix failures before pushing, except for the verified unresolvable dependency findings described below.
2. Check prerequisites first. During implementation run affected gates with `./bin/slk check ready --only <id-or-group> --output brief`. Use `--list` when selectors are unknown. After relevant edits, run the full `./bin/slk check ready --output brief`. Reuse a successful full run when the application tree is unchanged, including after qualifying documentation edits. Diagnose failed gates with focused checks. For an unchanged checkout use the full ready profile with `--resume <report.json>` to reuse eligible passes. If the same failure occurs twice, identify and address its cause before retrying.
3. Optional native macOS/Windows portability and deployed acceptance require their own environments. Use `./bin/slk check native` and `./bin/slk check release --target staging` (or an explicitly authorized production read-only target), respectively. These commands do not deploy. Report failures and the actual validation scope.
4. Review the final diff for security regressions and unintended generated files; curl the relevant `localhost:8080` route after frontend changes. Never weaken checks, suppress advisories or raise the Directus cap to obtain a pass. Follow the publication rules above. These checks do not authorize deployment.
5. After the full run, a push may proceed when the only remaining failures are verified dependency advisories that cannot currently be resolved within project constraints or cannot affect the supported Linux workflows. Investigate current upstream advisories and fixes. Document exact packages, versions, advisory IDs, the supported-environment disposition and the check report in the PR description and final response. Reverify existing dispositions before reuse. Keep raw audit findings, nonzero exit statuses and reports intact. This exception excludes registry/network failures, uninvestigated advisories, newly introduced applicable vulnerabilities and functional check failures. It grants no deployment authorization.
6. [Check runner reference](docs/CHECKS.md) documents prerequisites and profiles. The shared plan is `bin/cli/check-plan.ts`; GitHub Actions calls the same runner. Keep workflow coverage and its targeted `bin/cli/checks.test.ts` regressions aligned when adding or changing gates.
7. Settle changes before starting the final gate. Launch each long check once with brief output and keep one job handle. Let that tool invocation wait for completion using the longest responsive yields supported by the client. Avoid separate model calls to poll status or reread logs. Inspect interim output only for actionable failures, timeouts, or a user status request. Review each result once unless new evidence warrants another look. Inspect failed IDs, exit statuses and relevant excerpts from the private logs in `.reports/checks/`. Use `--output summary --tail 12` for inline excerpts and JSON for programmatic parsing. For commands outside the runner, save verbose output to a file and preserve the command's exit status. Report the actual validation scope and blockers.
8. Handle routine edits, lookups and checks directly. Reserve subagents for substantial independent work when delegation is authorized.

## Pull requests after pushing

After each push, verify the remote branch points to the checked commit. Look
for an open GitHub PR from that branch and update it in place. Preserve its
base, reviewer notes and contributor edits unless the user requests a change.
Never create duplicate PRs.

If there is no open PR, create one automatically. Use the user's requested
base when given. Otherwise target `main` from `staging`, the parent branch
for dependent work, or `staging` for independent working branches. Check the
full diff against the base. Skip empty diffs and self-PRs.

Give the PR a specific title and explain the problem, user-visible changes,
important implementation choices, verification results and remaining risks.
Include relevant measurements, rollout requirements and dependencies on other
PRs. Omit secrets and machine-local links. Verify the PR base, head commit and
published description, then report its URL and any outstanding checks or conflicts.
Respect explicit instructions to skip or defer a PR. Publishing a PR does not
authorize merging or deploying it.

## Deployment

Staging requires `staging` at `origin/staging`. Production requires `main` at `origin/main`.

Fetch both remote branches with `git fetch origin main staging` before each deployment. Apply these rules to the requested environment only.

- **“Deploy to staging”** means deploy the permanent `staging` branch to staging. Ensure it is rebased on the latest `origin/main`. If `git merge-base --is-ancestor origin/main staging` succeeds, the base is already current. Otherwise, rebase unpublished work on the latest main, preserving shared history. If bringing staging up to date would require rewriting published commits, resolve that conflict with the user before proceeding. Never force-push a shared branch.
- Before every authorized staging deployment, run `ssh root@staging apt-get distclean` to clear cached APT archives and package indexes, then check free space in the Podman image store. This staging-only cleanup has standing approval and needs no separate confirmation. Keep all deployment disk checks in place. Refresh package indexes with `apt-get update` before the next package installation.
- After verification and pushing `staging`, confirm `git merge-base --is-ancestor origin/main origin/staging` succeeds and the verified revision matches `origin/staging`. Run `./bin/slk deploy staging --local-build` from the repository root. The CLI builds Directus and the frontend locally from a clean checkout of that revision and streams them over SSH. The staging host supports `ssh root@staging` and the CLI runs the release as `deploy`. Leave `main` and production untouched.
- **“Deploy to prod” or “deploy to production”** means deploy the latest `origin/main` to production using the [production updater](docs/PRODUCTION_UPDATE.md). First run `git rev-list --count origin/main..origin/staging`. If the count is nonzero, warn the user before deploying that main is missing staging commits and a merge may be required to include all desired functionality. Summarize the missing changes. Merge staging into main and push main only when explicitly authorized, then verify the resulting revision.
- For production releases, include the [Caddy acceptance steps](docs/PRODUCTION_UPDATE.md#production-caddy-acceptance). Check the installed import against the deployed commit and test compression over public HTTPS. The updater only reports drift. Record unresolved drift or a missing host change approval as incomplete acceptance.
- Require explicit user authorization for each deployment. A staging request never authorizes a production deployment or a change to any other server.

### Rules for deployment

- Use the deployment CLI as `deploy`. The designated server checkout must be clean, on the branch for that environment and at its latest fetched remote commit. Record the full commit SHA and verify that both running application images serve that exact revision.
- Every build must be reproducible from that commit using the checked-in build instructions, dependency lockfiles and pinned build inputs. Never deploy from a feature branch, Git bundle, source archive, file copy or synced working tree.
- Never edit files or application state directly on a deployed environment. Make tracked changes in the repository and deploy them through the standard workflow. Change an environment's configuration directly only when the user explicitly requests that configuration change.
