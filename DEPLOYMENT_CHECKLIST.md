# Deployment acceptance

Use restored staging data before production. Current constraints are in
[PROJECT_DECISIONS.md](PROJECT_DECISIONS.md); host/runtime details are in
[PODMAN.md](PODMAN.md). Directus remains **11.17.4**.

## Prepare and build

Routine application updates can now run with `slk release update --env production`
after the one-time [production updater installation](docs/PRODUCTION_UPDATE.md).
It automates the checkpoint, cloud readback, temporary database restoration, build,
YAML import and application cutover below while retaining existing datastores.
Privileged host-policy changes and datastore migrations remain separate operations.

1. Preserve a verified off-host database/uploads/configuration/gateway backup and
   all active `podman/core-storage/` overlays. Confirm restore and build RAM/disk.
   Apply the [five-backup retention policy](docs/BACKUP_RETENTION.md); nightly
   Restic storage and local release rollback checkpoints have separate scopes.
2. Install the reviewed revision/locks without overwriting private dotenv files.
   Keep source readable and private files mode 0600/0400; do not recursively chmod
   uploads/source or repeat completed major-service upgrades.
3. Prepare the rootless host, real application DB role and imported policies on
   the restored target. Production startup checks reject an unprepared target.

```bash
./bin/slk stack doctor --env production
./bin/slk stack build --env production
./bin/slk stack start --env production --import --prepare-only
```

Preparation leaves frontend stopped. Maintenance is a fallback, not a CMS write
lock; pause external/editorial writers during sensitive operations. Build source,
locked dependencies, extension bundles and matching YAML together.

The release backup supports existing native-secret database containers as well as
new mounted-environment containers. It uses their effective bootstrap identity and
streams the archive directly to the private checkpoint. A failing environment
loader aborts the backup; it never falls back to stale inherited values.
The database name comes from the selected private Directus dotenv (`DB_DATABASE`),
as with `slk database export`. A datastore's `POSTGRES_DB` is its initialization
default and may refer to an obsolete database after a restored-database cutover.
Before approving a checkpoint, verify its off-host bytes and restore/check
representative current application data and paid translation memory, rather than
schema presence alone. The automatic updater reads back every encrypted cloud
payload and restores the checksum-identical dump into a temporary database,
comparing its counts with the captured baseline. Periodically rehearse disaster
recovery on a separate host as well.

For the first native-secret-to-mounted-runtime transition, retain a clean checkout
of the previous revision and its previous release CLI for rollback. Its compose
configuration and entrypoints match the previous images; the current coordinator's
ordinary application rollback assumes compatible runtime entrypoints. Preserve all
private environment files separately in the verified off-host checkpoint. Do not
recreate or upgrade data services as part of this application-only transition.
Adapt `podman/slk-application-only.service.example` for boot: it starts the retained
named datastore containers and uses the CLI with `--no-deps` for the new app,
waiting for CMS health and reconciling the translation identity before frontend.
The ordinary whole-stack unit would recreate datastores from the newer Compose
pins; use it only after the separate verified datastore migration.

## Private service identities

Use the mounted private CLI administrator credential:

```bash
slk_private="$(mktemp -d /tmp/slk-release.XXXXXX)"
chmod 700 "$slk_private"
./bin/slk stack compose --env production -- exec -T -e DIRECTUS_URL=http://127.0.0.1:8055 directus \
  node /directus/cli/tasks/provisionServiceUsers.ts > "$slk_private/service-users.env"
chmod 600 "$slk_private/service-users.env"
```

Provisioning reuses strong existing tokens and rejects conflicting accounts. Copy
private server/preview values into `src/frontend/.env`; never use public runtime
config for them. Set real mail-flow UUIDs, canonical/public/private URLs and strong
signing/session secrets. Translation-worker setup is in its separate operator
guide. Production start/restart/release activation now provision the translation worker
automatically when translation generation and a provider key are enabled. Existing worker
tokens are reused; the selected private frontend dotenv is synchronised before frontend
is recreated. Provisioning failure blocks startup. Set `SLK_DEPLOYMENT_TARGET=staging`
in staging's private frontend dotenv or release host configuration, including when using
`--env production`; staging serves stored translations without background generation or
automatic worker provisioning. Use `future` for preview hosts. Development always disables
background generation. If needed, rehearse/apply the restricted database-role cutover from README.

Before releasing the [outbound email guard](README.md#outbound-email), confirm
the private Directus setting `SMTP_SEND_MODE=simulated` on staging and
`SMTP_SEND_MODE=live` for intended production delivery. Verify deployment identity,
canonical CMS URL and Listmonk permissions. Check that `SMTP_SIMULATED_MAIL_ADDRESS`
resolves to one restricted mailbox. The attached `original.eml` includes Bcc
recipients and may contain account links.
Release the rebuilt Directus runtime, extension, template and Nuxt together.
Check configuration and offline test results without sending a message.

## Caddy and runtime verification

For routine production updates, complete [production Caddy acceptance](docs/PRODUCTION_UPDATE.md#production-caddy-acceptance)
even when the application updater succeeds. Record the deployed revision, gateway
digest and live JavaScript and CSS compression checks in the release PR.

Validate/reload the selected Caddy gateway with the host's real TLS configuration.
Keep isolated CMS guards, explicit trusted forwarding and separate API/page/asset
budgets. Verify loopback application listeners, private data services, CSP/CORS/
referrers, resource limits and required disabled CMS surfaces.

```bash
./bin/slk stack start --env production
./bin/slk stack audit --env production
npm --prefix bin/test_suite run test:public -- https://www.stadt-land-klima.de
```

Use the staging origin on staging. Verify actual content/search/media, controlled
candidate/editor operations, nonce CSP and real configured integrations. Test a
real `/contact` search hit; HTTP 200 with empty fallback is insufficient. Writable
full workflows run only on isolated fixtures.

After an ordinary dotenv edit use `slk stack restart <service> --env production`.
Validate the new effective setting with a safe functional check; do not print
credentials or rely on inspect metadata (which intentionally has no mounted
secret values). No image rebuild is needed. Explicit `NUXT_*` keys override their
legacy aliases. Topology/image changes and persisted-account rotation are separate.

## Legacy credentials, if still present

Only after replacement access passes acceptance, review
[credential-rotation.yaml](src/directus/cli/credential-rotation.yaml). Candidate
invitation tokens and municipality preview links remain **retained**. The tool
only revokes legacy Frontend-role accounts, not arbitrary exposed administrators.

```bash
./bin/slk stack compose --env production -- exec -T -e DIRECTUS_URL=http://127.0.0.1:8055 \
  -e PUBLIC_URL=https://www.stadt-land-klima.de directus \
  node /directus/cli/tasks/retireCredentials.ts plan /directus/.tmp/credential-retirement.json \
  --policy /directus/cli/credential-rotation.yaml
./bin/slk stack compose --env production -- cp directus:/directus/.tmp/credential-retirement.json "$slk_private/"
./bin/slk stack compose --env production -- cp directus:/directus/.tmp/credential-retirement.json.links.json "$slk_private/"
```

Review/back up both private files off-container, pause credential-issuing writers,
then apply the same reviewed plan with unchanged policy selection:

```bash
./bin/slk stack compose --env production -- exec -T -e DIRECTUS_URL=http://127.0.0.1:8055 \
  -e PUBLIC_URL=https://www.stadt-land-klima.de directus \
  node /directus/cli/tasks/retireCredentials.ts apply /directus/.tmp/credential-retirement.json \
  --policy /directus/cli/credential-rotation.yaml
```

Verify suspension/token removal and website access. Resume the same plan after a
partial failure; never restore exposed tokens as rollback or rotate retained
candidate/preview links as part of this operation.

## Localteam forwarding rollout

Details are in [the README](README.md#localteam-forwarding-addresses). The sync
stays off until `SLK_LOCALTEAM_MAIL_SYNC` is set in the private Directus dotenv.

1. Import the YAML so `receive_mail`, `previous_slugs` and the profile opt-in exist.
2. On staging, set `plan` with a Stalwart key limited to `sysDomainGet` and
   `sysMailingListGet`. Restart Directus and review the
   `app.localteam-mail-sync.*` events. To test delivery on staging, use a test
   domain with `SLK_LOCALTEAM_MAIL_TEST_RECIPIENT` instead; staging never writes
   `stadt-land-klima.de`.
3. On production, start with `plan` and the same read-only key. Review the planned
   creates and retirements against live data.
4. Switch production to `apply` with the write key (`sysMailingListCreate`,
   `sysMailingListUpdate`, `sysMailingListDestroy` added) and restart Directus.
   Confirm no `guarded.*` warning, and verify inbound delivery with an approved
   test team before publishing team addresses.

## Finish acceptance

Run actual image regressions/audits with Podman and retain raw artifacts. The
reviewed image dispositions expire **2026-11-24** and need evidence-based renewal.
Check search reconciliation, safe logs, Redis/rate limits and real SMTP/providers.
Purge identified stale application/CDN responses only; never `FLUSHALL` Redis.
Record revision/date, restore evidence, effective runtime changes and smoke results.
Verify certificates, reboot/systemd recovery and remote CI/branch protection on the
actual target. Local tests do not establish production acceptance.
