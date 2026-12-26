# Stadt.Land.Klima!

Nuxt frontend and Directus CMS with PostgreSQL/PostGIS, Redis and Meilisearch.
Deployment uses **rootless Podman and Caddy**. Directus stays **11.17.4**.

- [Project decisions](PROJECT_DECISIONS.md): architecture, roles, security and current owner decisions.
- [Podman operations](PODMAN.md): host requirements, private runtime mounts, build/start/restart, storage and recovery.
- [Central logging](docs/CENTRAL_LOGGING.md): opt-in host journal forwarding, monitoring-server setup and [component alternatives](docs/LOGGING_ALTERNATIVES.md).
- [Deployment acceptance](DEPLOYMENT_CHECKLIST.md) and [Caddy gateway](caddy/README.md).
- [Feature/test inventory](FEATURES.md), [cleanup decisions and search differences](docs/REPOSITORY_CLEANUP.md).
- [Agent instructions](AGENTS.md), [CMS translations](DYNAMIC_CONTENT_TRANSLATION.md), [CLI](src/directus/cli/README.md), [test suite](bin/test_suite/README.md).

Designs: https://www.figma.com/design/xOUA8jmhBBreYvmZRdlFSn/Stadt.Land.Klima!

## Editing website pages

Open **Seiten** in Directus. Edit the existing entry for a path or create one
with a name and a relative slug such as `kampagne/sommer`. Each published path
can have one owner. The homepage uses `index`.

1. Choose **Markdown** to write in Directus or **blökkli** to edit blocks on
   the website. Switching preserves the other source. Existing entries with
   no source selected keep their blocks and legacy HTML fallback.
2. Use **Standard** for new standalone pages. For a fixed public page like
   `map` or `projects/submit`, choose **Prepend**, **Append** or **Replace**.
   Standard leaves a coded page unchanged. Detail routes, redirects, embeds,
   private workflows and API paths are reserved.
3. Publish the page record. For blökkli, sign in on the website, open the
   page and publish the blocks in the editor. An empty replacement keeps
   the coded page visible to visitors. Restore the original page by
   selecting Standard or unpublishing the override.

The CMS import creates `spenden` with an editable donation block. Edit its
eyebrow, title and description inline. Empty text uses the existing localized
copy. The Betterplace project is shared with the donation widget.

## Operations CLI

Use the Node version pinned in `.node-version` before installing or running the
CLI. It requires Node 24 or newer with native TypeScript support; Node 22.14.0
cannot load the CLI's `.ts` entrypoint. With nvm, run these from the repository root:

```bash
nvm install "$(cat .node-version)"
nvm use "$(cat .node-version)"
npm ci --prefix bin
```

Then use
`./bin/slk --help` or `./bin/slk <group> --help`. All former bin shell scripts are
replaced by this TypeScript CLI. Commands default to development; select
`--env production` explicitly for production. Put tool/provider arguments after
`--`, for example `./bin/slk database sql --env production -- -c 'SELECT 1'`.

Help includes a mint-green FIGlet header on color terminals; redirected output is
plain text. `NO_COLOR` disables color and `FORCE_COLOR=1` enables it explicitly.
Incomplete commands print the relevant help and exit with status 1 before any
operation starts. `./bin/slk --version` reports the Git tag/revision and appends
`-dirty` for tracked changes; source archives without Git metadata say so explicitly.

Flush application caches for the selected local stack with:

```bash
./bin/slk cache flush
./bin/slk cache flush --dry-run
```

The command clears Directus caches, restarts CMS/frontend memory caches and
removes development Nuxt/Vite caches. It briefly interrupts both services and
preserves Redis sessions/protection state, stored translations, search indexes
and production output. See [cache operations](PODMAN.md#flushing-application-caches)
for environment selection and scope.

## Development

Prepare the host as described in [PODMAN.md](PODMAN.md#host-requirements). Image
builds do not require runtime credentials; configure the four private dotenv files
before starting services (existing checkouts may need to move their database and
search configuration from `docker/` to `podman/`):

```bash
./bin/slk stack build --env development && ./bin/slk stack start --env development --import
```

For an older development Podman, append
`--unsafe-skip-podman-version-check` to each `stack`, `cms` or `cache` command. This explicit,
development-only option skips the engine version check and prints a warning;
all other preflights remain required. See [the override instructions](PODMAN.md#unsafe-development-version-override).

Frontend: http://localhost:8080; CMS: http://localhost:8081. Frontend source
hot-reloads. The first start requires `--import`; normal startup checks the schema
before running custom migrations and reports this requirement on an empty database.
Import the code-first configuration using:

```bash
./bin/slk cms import --env development
```

Configure the private CLI administrator token in the host Directus dotenv file.
On a fresh installation, create it through authenticated CMS administration;
bootstrap passwords do not reset persisted accounts. Development start/restart
automatically provisions the private website identities and synchronizes the
frontend credentials without rotating existing account tokens. Readiness checks
the layout and catalogue APIs as well as the HTML response. Production identity
setup remains the explicit service-provisioner workflow in the deployment checklist.
Never put a CMS service token into public runtime configuration.

## Production and runtime configuration

```bash
./bin/slk stack build --env production
./bin/slk stack start --env production --import
```

Use the ordered [deployment checklist](DEPLOYMENT_CHECKLIST.md) on staging first.
`start --import --prepare-only` keeps frontend stopped during setup. The updater
backs up before updating/importing; `--no-backup` is an explicit recovery choice.
Maintenance uses Caddy on loopback 9090; application/CMS ports are loopback 9000/9001.

Private dotenv files are read-only mounts, never image inputs. Their values are
loaded on every container start, including legacy frontend-to-Nuxt runtime aliases.
After changing settings, restart the affected service:

```bash
./bin/slk stack restart --env production frontend
./bin/slk stack restart --env production directus
```

No rebuild is required for runtime keys. Image/source changes still require a
build; published-port/mount/resource changes require recreation. Persisted account
passwords must be rotated in the actual service as well as its private config.

## Weekly rating CSV mail

The measure-rating report is restricted to the real HTTPS production site
(`stadt-land-klima.de` or `www.stadt-land-klima.de`) with `SLK_ENV=production` and
`SLK_DEPLOYMENT_TARGET=production`. Staging/future never send this report,
even with production builds. Set `REPORT_ENABLED=false` in the private Directus
dotenv to disable it; `true` cannot bypass the environment/origin guards. An unset
switch retains the guarded production default. Optional `REPORT_CRON` and
`REPORT_RECIPIENT_EMAIL` retain their existing defaults.

On an older staging release without these guards, disable the
`hook-measure-rating-reports` extension through Directus extension management.
This unloads its scheduled hook without disabling other scheduled jobs or mail.
Keep the private disable switch for the subsequent code release. Changing source
requires the normal reviewed build/deployment; changing private settings alone
cannot add a guard to an already compiled extension.

## Configuration, extensions and migrations

The source of truth is `src/directus/` YAML; never replace its importer with SQL
permission edits or broaden public-role access. Policies import before roles.
The normal importer retains supported legacy-content preflights, outbox triggers
and idempotent seeds needed by restored/fresh databases.

After an extension change install/build its locked dependencies, then rebuild the
Podman Directus image and restart/recreate the CMS to load its compiled bundle.
`./bin/slk extensions build` checks all maintained packages. Deployment
must use matching source, locks, bundles and YAML.

```bash
./bin/slk cms migrate --env production
```

The migration launcher backs up, imports YAML and applies pending registered
migrations. Use `development` for local fixtures. Core-service major upgrades use
explicit verified restores, not image-tag changes over old data. Keep private
`podman/core-storage/` overlays in off-host backups; never use `down -v` for upgrades.
See [PODMAN.md](PODMAN.md#storage-and-recovery).

## Database application-role cutover

Rehearse this on restored staging data with real imports and backup restoration.
Keep the separate bootstrap operator and a private directory for the plan:

```bash
slk_private="$(mktemp -d /tmp/slk-role.XXXXXX)"
chmod 700 "$slk_private"
./bin/slk database role --env production -- plan "$slk_private/database-role.json" slk_app
```

Review the private plan (it contains the generated password), stop frontend and
CMS, and keep PostgreSQL running. Then:

```bash
./bin/slk stack compose --env production -- stop frontend directus
./bin/slk database role --env production -- apply "$slk_private/database-role.json"
```

Copy the resulting application-role values into `src/directus/.env`. Keep
`podman/database/.env` as the separate bootstrap operator. The tool refuses drift,
active clients, unexpected ownership and an existing target role; ownership
changes are transactional and preserve PostGIS members. It retains application
DDL for imports, not cluster administration. Separate runtime/migrator roles are
future work. Do not rerun apply after success or restore SUPERUSER as a shortcut.

## Checks

Choose validation by task scope: read-only investigations use relevant evidence,
and qualifying Markdown-only edits use the focused formatting, diff and link
checks in [documentation-only validation](docs/CHECKS.md#documentation-only-validation).
Application changes still require the complete readiness run. CLI and CI gates
are unchanged.

```bash
./bin/slk check ready --output summary --tail 12
./bin/slk check ready --only static --output summary --tail 12
./bin/slk check quality --list
```

The shared TypeScript check runner is used locally and by all four GitHub Actions
workflows. It prints concise results and bounded failure excerpts while retaining
complete private logs and a JSON report in `.reports/checks/`. Prefer summaries for
assistant work; use JSON for programmatic parsing and `--output full` when the
complete stream is needed. Read saved failure logs instead of rerunning checks
only to obtain more output. Exit statuses determine results; filtered text never
decides whether a check passed. Selected checks include their prerequisites.

See [the check runner reference](docs/CHECKS.md) for setup, profiles, selectors,
timeouts, native/deployed limitations and report handling. The existing
`./bin/slk test dev` and `./bin/slk test full` commands remain available; the full
CMS fixture suite is writable and requires disposable data. The `ready` runner
executes the development suite's unit and live halves once each.

## Outbound email

Configure `SMTP_SEND_MODE` and `SMTP_SIMULATED_MAIL_ADDRESS` in the private
**Directus** dotenv and recreate Directus after changes. Build and release
the patched runtime, CMS extensions, templates and frontend together.

| Mode                  | Effective delivery                                                                                                                                                                                          |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `simulated` (default) | Only `SMTP_SIMULATED_MAIL_ADDRESS` appears in To, Reply-To and the SMTP recipient list. The configured sender sends the original subject, a fixed German staging notice and one attachment, `original.eml`. |
| `live`                | Original delivery only with `SLK_ENV=production`, locked `SLK_DEPLOYMENT_TARGET=production` and Directus `PUBLIC_URL` on the HTTPS origin of `stadt-land-klima.de` or `www.stadt-land-klima.de`.            |

Compose presets the simulation mailbox to `accounts+staging@stadt-land-klima.de`.
Set exactly one plain email address to override it. A missing effective address,
blank value, address list or malformed mailbox blocks simulated delivery.
Missing, invalid or mismatched mode or site settings select simulation. Explicitly
provision `live` before production rollout. Set `simulated` on staging even though
the staging target forces simulation. Development keeps its pinned local logger.

Open `original.eml` in a mail client to inspect the rendered message, including
the intended To, Cc **and Bcc**, sender, Reply-To, text, HTML and attachments.
The preview excludes custom headers, raw MIME and envelope overrides. It can
contain personal data and working reset links. Restrict access to the mailbox
and development logs, disable forwarding and automatic replies, and keep retention
short. Manual mail-client links and independent external campaigns are outside
this guard.

The pinned [mailer patch](podman/directus/security-patches/mail-patches.ts)
runs after Directus email filters and checks the compiled envelope before
transport. Verify offline with `./bin/slk check ready --only image.audit --output brief`
and the newsletter tests. The container audit reports the effective mode
without sending mail. Never send test email to verify routing.

## Newsletter runtime configuration

The frontend's private runtime dotenv must provide `LISTMONK_ENDPOINT`,
`LISTMONK_API_USERNAME`, `LISTMONK_API_TOKEN`, and the numeric default
`LISTMONK_LIST_ID`. The `NUXT_LISTMONK_*` runtime overrides are also supported.
These values are server-only; keep credentials out of Git and public Nuxt config.
The deployed frontend reads the mounted dotenv at startup, so changing it requires
restarting the frontend. A successful frontend build or homepage health check does
not verify newsletter configuration.

Before a release, verify the configured provider's authenticated `/api/lists`
response and that the selected default list exists and uses double opt-in. The
website's read-only `/api/newsletter-lists` route must return the intended public
lists. Missing endpoint/API credentials produce an unavailable newsletter service;
do not replace an existing private dotenv with the empty example during deployment.
Run diagnostic commands through the runtime environment loader: a bare container
`exec` does not inherit the mounted dotenv values loaded by the server process.

Nuxt resolves allowed list UUIDs with read-only credentials. It sends a
validated request to `POST /consent/newsletter/website` using the private
Frontend-Server identity. Only Directus can prepare and mail a confirmation.
A successful public request discloses no subscription or suppression status.

### Directus newsletter management

Set the same four `LISTMONK_*` keys in the private **Directus** runtime dotenv.
Use the public-facing HTTPS base URL without `/api`, an active public double
opt-in default and a dedicated API user. Keep Nuxt's credentials read-only.
For Listmonk 6.2, allow subscriber lookup across lists (`subscribers:get_all`
with full list visibility), list reads, and `subscribers:manage` with management
restricted to the intended lists. No SQL query permission is needed. Exclude
addresses, query strings and confirmation URLs from provider and proxy logs.

Live signup uses [Listmonk subscriber management](https://listmonk.app/docs/apis/subscribers/)
without invoking its public subscription or resend APIs. A new subscriber is
created with **zero lists** and automatic opt-in email suppressed. A separate
bulk operation adds only unconfirmed memberships. Directus verifies those
memberships and sends the [list-specific confirmation link](https://github.com/knadh/listmonk/blob/v6.2.0/cmd/subscribers.go)
through `MailService`. Keep the confirmation page enabled for an explicit click.
Review this contract before any Listmonk upgrade. In simulation the CMS skips
subscriber operations. The preview shows the same text with an inactive
confirmation button. Pending status
is transient and withdrawal is unavailable.

Import the schema including `newsletter_requests` and restart Directus with
the configured environment. Without it, terms acceptance still works and the
newsletter panel reports an unavailable service. Use an isolated provider
outside production. See [newsletter operations](docs/COMPLIANCE_OPERATIONS.md#newsletter-management)
and [failure logs](docs/CENTRAL_LOGGING.md#newsletter-synchronisation).

## Local-team registration mail

Directus needs private `EMAIL_TRANSPORT=smtp`, `EMAIL_FROM`, `EMAIL_SMTP_HOST`,
`EMAIL_SMTP_PORT`, `EMAIL_SMTP_SECURE`, `EMAIL_SMTP_USER` and `EMAIL_SMTP_PASSWORD`.
Keep these in its mounted private dotenv; never commit credentials. Production
must not use the development sendmail logger or `/bin/false`. Restart Directus
through the maintained deployment workflow after updating private settings.

Production connectivity checks on 2026-11-19 found standard ports 465/587 to
`mail.stadt-land-klima.de` unreachable from the application container. The existing
mail server also publishes implicit TLS on port 2465; verify that endpoint from
the target host with certificate verification enabled before selecting it.
`EMAIL_SMTP_SECURE=true` is required for implicit TLS on either 465 or 2465.
Use Nodemailer's [connection verification](https://nodemailer.com/smtp#verifying-the-connection)
to check TLS/authentication without sending email. This does not test sender or
recipient acceptance. Do not disable TLS certificate checks to solve connectivity.

The two administrator-protected registration flows must be configured through
`DIRECTUS_FLOW_NOTIFY_ADMIN` and `DIRECTUS_FLOW_WELCOME_EMAIL` in the frontend's
private dotenv. Rebuild the pinned Directus runtime as well as the frontend when
releasing this fix: the source-verified mail-operation patch makes synchronous
flows await transport acceptance and propagate sanitized send failures. Native
mail rate limits and the checked flow YAML remain unchanged.

`steps.email` confirms an accepted welcome message containing the password link,
not link generation. Registration preserves the created team/account if mail
fails, so do not submit the same registration again as a delivery retry. Re-send
through an approved operator workflow after restoring SMTP. Actual inbox delivery
and newsletter double opt-in need an explicitly approved test recipient.

## Contact recipients and group mail

The contact categories, new local-team notifications and Erfolgsprojekte
notifications support overrides in the frontend's private dotenv. Each value in
`NUXT_MAIL_RECIPIENTS` is either a single email address or a key from
`NUXT_AUTHENTIK_MAIL_GROUPS`. Supported routes are `legal`, `inaccuracy`, `bug`,
`suggestion`, `cooperation`, `press`, `localteam`, `thesis`,
`other`, `localteam_registration`, and `erfolgsprojekte`. Unspecified local-team inquiries and registrations go to `community@stadt-land-klima.de`.
`ERFOLGSPROJEKTE_NOTIFICATION_EMAIL` remains the fallback for article submissions.

The contact form uses one `localteam` category for joining and founding.
Legacy `localteam_join` and `onboarding` links and submissions map to it.
Set the `localteam` recipient explicitly if the former routes used different
addresses. The fallback order is `localteam_join`, then `onboarding`, then the
community mailbox. The normal YAML import also runs `migrateFeedbackCategories.ts`
to reclassify existing inquiries without sending notifications. Registration
continues to use its own route.

For example, configure the local-team department once in Authentik and route all
inquiries and registrations to its primary address. Use the department or project group's
UUID as the value and the Directus Team's `team_key` as the key when linking a
public Team on `/organisation`. Keys written for the former organisation chart
(`lokalteams`, `technik`, `kommunikation`, `massnahmen`, `finance`, `steuerkreis`,
`vorstand`, `kassenwart`) are still accepted for the renamed Teams, so existing
settings keep working until they are updated.

```dotenv
NUXT_MAIL_RECIPIENTS='{"localteam":"localteams","localteam_registration":"localteams","press":"presse@example.org"}'
NUXT_AUTHENTIK_MAIL_GROUPS='{"localteams":"6a4135c0-a7f2-428a-bca3-408e26ca3709"}'
NUXT_AUTHENTIK_URL=https://identity.example.org
NUXT_AUTHENTIK_TOKEN=
```

Give the Authentik service account permission to view the selected groups. Use
the group name for the department/project name and set the following group
attributes. The website uses the primary address and name of linked public
teams. It refreshes the group response after one minute.
[Authentik group attributes](https://docs.goauthentik.io/users-sources/groups/group_ref/)

```yaml
mail: community@stadt-land-klima.de
mailAlias:
  - onboarding@stadt-land-klima.de
mailRecipients:
  - volunteer@example.org
```

The sync command uses Stalwart's JMAP management API (Stalwart 0.16 or newer).
Put the Authentik settings above and `SLK_STALWART_URL` and `SLK_STALWART_TOKEN`
in a private dotenv on the host that runs the command. The Stalwart API key
needs `sysDomainGet`, `sysMailingListGet` and, for apply, `sysMailingListCreate`
and `sysMailingListUpdate`. Keep the Stalwart key on that host; the localteam
forwarding sync below uses a key in the Directus environment.
[Stalwart JMAP management API](https://stalw.art/docs/ref/object/mailing-list/)

```bash
node --env-file=/path/to/mail-sync.env bin/slk mail-sync plan
node --env-file=/path/to/mail-sync.env bin/slk mail-sync apply
```

Run the plan before the first apply. Repeated applies reconcile the primary
address, aliases and forwarding recipients. An existing mailing list can be
linked by setting its description to `SLK Authentik group <group UUID>` after
reviewing its current addresses. The sync reports address conflicts and keeps
existing accounts and unlinked lists intact. Lists removed from the mapping
can be retired by an operator in Stalwart. To keep the lists current, run
`apply` from a single scheduled job and monitor its exit status.

Import the Directus YAML before starting the frontend revision that writes
`feedback.notification_email`. Verify the primary and alias addresses with a
test mailbox on the intended Stalwart instance before routing website mail to a
new group.

### Localteam forwarding addresses

Each draft or published Directus localteam can receive email at
`<slug>@stadt-land-klima.de`. Stalwart holds the address as a mailing list; there
is no mailbox or login. Directus owns the data and pushes it to Stalwart:

- The team's active admin always receives the mail. Members receive it once they
  tick the team under **E-Mails an Lokalteam-Adressen** on their own profile in
  Directus Studio. Inactive users never receive it.
- Set the slug in Directus Studio. Lowercase letters, digits and hyphens are
  allowed; without a slug the address is `localteam-<UUID>`. A renamed team keeps
  its former slugs as aliases, and no other team can take them.
- Archiving or deleting a team, or leaving it without any recipient, retires its
  list.

The `hook-localteam-mail-sync` extension reconciles every list tagged
`SLK localteam <UUID>` on the configured domain after each relevant change to a
team, membership or user, and once a day at 03:00 to repair missed changes (for
example while Stalwart was unreachable). Lists without that tag are never
changed. Add these values to the private Directus environment:

```dotenv
SLK_LOCALTEAM_MAIL_SYNC=plan
SLK_STALWART_URL=https://mail.example.org
SLK_STALWART_TOKEN=
SLK_LOCALTEAM_MAIL_DOMAIN=stadt-land-klima.de
```

Staging runs the production profile on restored production data, so the hook
only writes `stadt-land-klima.de` on the real production deployment
(`SLK_ENV=production`, `SLK_DEPLOYMENT_TARGET=production` and `PUBLIC_URL`
`https://stadt-land-klima.de`). Everywhere else `apply` for that domain falls
back to read-only `plan` and logs `app.localteam-mail-sync.guarded.production-domain`.
Staging and development may apply to a separate test domain only with
`SLK_LOCALTEAM_MAIL_TEST_RECIPIENT`: the lists still mirror the teams, but every
list forwards only to that inbox, never to restored member addresses. Without
it, `apply` falls back to `plan` (`guarded.test-recipient-missing`). Production
refuses a test inbox and leaves the sync disabled.

To preview production changes without any write, run staging or the first
production rollout with `plan` and a Stalwart key limited to `sysDomainGet` and
`sysMailingListGet`; Stalwart then rejects writes even if the configuration is
wrong. A staging plan reflects the restored snapshot, not live production data.

The domain must be enabled in Stalwart. The API key needs only `sysDomainGet`,
`sysMailingListGet`, `sysMailingListCreate`, `sysMailingListUpdate` and
`sysMailingListDestroy`. Roll
out in two steps: with `plan`, the CMS logs the changes it would make
(`app.localteam-mail-sync.*` events with team IDs, never addresses) without
writing. Review them, then switch to `apply` and restart Directus. Monitor
`app.localteam-mail-sync.failed`, `conflict` and `unavailable` events. A conflict
means the address is already used by another Stalwart list; that team keeps its
current list until the clash is resolved.
Verify inbound delivery with an approved test address on the intended Stalwart
instance before publishing team addresses.

## Newsletter SMTP routing on staging

The newsletter service is operated separately in `/home/deploy/newsletter`.
Its application needs the SMTP hostname to reach the host's published mail
listener, rather than container loopback. Preserve its existing host-gateway
mapping when moving that separately managed service:

```yaml
extra_hosts:
  - "mail.stadt-land-klima.de:host-gateway"
```

Keep the SMTP hostname, credentials and TLS hostname verification in Listmonk
settings. The recorded staging connectivity and STARTTLS/authentication checks
did not send email; actual delivery still needs acceptance. This repository change
does not rename or deploy files in that external service directory.

Canonical/social/sitemap URLs use runtime `PUBLIC_URL` (or explicit
`NUXT_PUBLIC_SITE_URL`), not incoming Host headers. SEO translations are checked
in German/English/Italian. Newsletter/Listmonk and other external integrations
remain separately operated; preserve actual routing and TLS hostname verification.

Portable application recovery uses `./bin/slk backup create` and `backup verify`;
see [the recovery guide](bin/PORTABLE_BACKUP.md). Production application release
coordination and private CMS-origin checkpoints are described in
[PODMAN.md](PODMAN.md#application-release-coordination).

## Staging releases

Commit changes directly to the permanent `staging` branch unless another branch
is explicitly requested. Push the verified changes to `origin/staging` before
deploying. To keep the application builds off the staging host, run this from
the repository root on the workstation.

```bash
./bin/slk deploy staging --local-build
```

The command fetches `origin/staging` and builds the Directus and frontend images
and frontend output in a temporary clean worktree. It streams them over SSH to
the `deploy` account. The host checks out `staging`, verifies the same revision,
image labels and output fingerprint, then imports Directus YAML and verifies the
running application. If the branch advances during the transfer, rerun the command.

The workstation needs rootless Podman and `podman-compose`. Builds use the
checked-in inputs without private configuration. The local frontend builder
defaults to 6 GiB of RAM and 8 GiB including swap. On a workstation with no
swap, the native bundler needs room alongside the 3 GiB Node heap. Setting
either `SLK_FRONTEND_BUILD_MEMORY_LIMIT` or `SLK_FRONTEND_BUILD_SWAP_LIMIT`
uses the configured Compose limits, including the Compose default for any
unset limit. Server builds and running services keep their existing limits.

The runtime base images
(`slk-runtime-env`, `slk-podman-{directus,frontend}-runtime:local`) are rebuilt
when their inputs differ. The staging image import requires at least 3 GiB
free after retention. Podman buffers the archive and then extracts new layers
on the same disk. A previous import exhausted 3.3 GiB, so allow extra space
when many layers change. Omitting `--local-build` builds on the server and requires
6 GiB free. Both paths prune abandoned releases, retain application rollback and
skip the production RAM preflight and verified release checkpoint. A failed
update prints the last lines of its remote systemd unit journal.

The command uses the `staging` SSH alias by default. Use `--remote <alias>` to
select another alias. Root and deploy logins both use the `deploy` login
environment. The default checkout is `~/stadt-land-klima` and the private
configuration is `~/.config/slk/staging.env`. Use `--remote-dir` and `--config`
for other absolute host paths.

Before the first release, the clean server checkout must contain the updater
that uses `origin/staging`. As `deploy`, add `staging` to the remote's tracked
branches if the clone has a restricted fetch list, fetch it, switch to the
tracking branch and install the locked CLI dependencies. Verify the checkout
against the reviewed revision before running the updater.

## Production releases

Promote a reviewed release by merging `staging` into `main` and pushing `main`.
Production builds on the server from `origin/main` and refuses prebuilt imports.

After the one-time [production updater installation](docs/PRODUCTION_UPDATE.md),
run as deploy from the repository root:

```bash
./bin/slk release update --env production
```

This fetches/checks out main, verifies an encrypted off-host checkpoint and an
isolated database restore, builds/stages the application, imports YAML and checks
the activated release. It preserves private dotenv files and running datastores.
`slk deploy update --env production` uses the same guarded workflow.
From a workstation or the server, add `--remote <ssh-alias>` to run the same
workflow over SSH as `deploy`. The default remote checkout is `~/stadt-land-klima`
in the `deploy` account. See the [remote update instructions](docs/PRODUCTION_UPDATE.md#start-the-update-over-ssh).
