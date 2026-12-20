# One-command production updates

Run from the repository root as the **deploy** user:

```bash
./bin/slk release update --env production
```

`slk deploy update --env production` is an alias. Both commands deploy
`origin/main`. First merge the reviewed `staging` branch into `main` and push
`main`. The staging server remains on `staging`. No per-release
tag, previous revision, manual YAML import or restart command is needed.

The updater automatically uses the sole private `~/.config/slk/production.env` or
legacy `~/.config/slk/future.env`. The filename `future.env` does not select the
retired environment: its explicit `SLK_DEPLOYMENT_TARGET=production`, project,
ports and environment-file paths remain authoritative. If both files exist,
select one explicitly:

```bash
./bin/slk release update /home/deploy/.config/slk/future.env --env production
```

## Reviewer policy rollout

Before promoting the first release that imports `Compliance-Reviewer`, deploy a
separately reviewed update of the Directus startup guard on the current main
branch **without importing the new policy**. Verify that release and keep its
images for rollback. The older guard rejects reviewer access after import.
Application rollback retains imported permissions.

During staging of a production release the updater checks that the previous
Directus image accepts the restricted reviewer reads and updates and rejects
missing MFA, unfiltered reads and unrestricted updates. Guard-only releases
must also recognise any reviewed personal grants retained after import. Keep
the rollout separate from importing policy or role changes.

Before downtime the incoming image checks localteam memberships and leaders
together. Resolve reported conflicts with the data owner as described in
[Multiple roles](MULTIPLE_ROLES.md). The importer repeats the check under
lock. Verify the effective transport mode against the intended production
setting. Production also requires [consent readiness](COMPLIANCE_IMPLEMENTATION.md)
before downtime and after import. Staging may report pending consent after
import. Repeat the readiness check after enabling the approved components
and documents, then test contributor access and newsletter signup before
sign-off. The updater checks the
imported permissions again before starting the website. Rehearse import,
cold restart and rollback on an isolated production-configured copy. Never
disable the guard to get past a failed check.

## Start the update over SSH

Run the same command from a workstation or from the server with an SSH alias
configured for the intended host. For example, with an alias named `prod`:

```bash
./bin/slk release update --env production --remote prod
```

The production `deploy update` alias takes the same SSH options. The command
uses the login user configured in the SSH alias. Both `User deploy` and
`User root` work. For a root login, the command switches to `deploy` before it
enters the checkout or runs the updater. Configure noninteractive authentication
and host-key trust for the account running `slk` on each machine. For a command
run from the server, the alias can target its own SSH listener.

Run the launcher from a checkout with CLI dependencies installed. On the server,
add `/usr/local/lib/slk` to your shell's `PATH` if you use the Node runtime from
the host installer.

The default remote checkout is `~/stadt-land-klima` in the `deploy` account.
Use `--remote-dir /absolute/host/checkout` for a custom location. The host checkout
must already have the updater and its CLI dependencies installed. The SSH command
adds `/usr/local/lib/slk` to the remote `PATH` for the installed Node runtime.

The target host fetches `origin/main`, backs up the deployment, builds and
activates the release. The workstation checkout and its environment files are
never uploaded. If config auto-discovery is ambiguous, pass the absolute path to
the private config **on the host** as the positional argument to `release update`
or via `deploy update --config`.

The command waits over SSH and returns the host command's exit status. Once the
update starts, use the printed service name to follow it from another terminal.
With a root SSH alias, use:

```bash
ssh prod runuser -u deploy -- journalctl --user -u SERVICE_NAME -f
```

With a `deploy` SSH alias, run `ssh prod journalctl --user -u SERVICE_NAME -f`.
If SSH disconnects after the user service starts, check that service's journal
before deciding whether to rerun the update.

## One-time installation

Merge the updater into main. Update the deploy checkout to that reviewed revision
once and install its CLI dependencies with `npm ci --prefix bin`. The first
checkout must preserve the ignored private dotenv files; never copy examples over
them. Subsequent invocations fetch, fast-forward main and install CLI dependencies
automatically, including when starting from a detached release checkout.

The cloud backup credentials remain root-only. From a clean, reviewed **root-owned
checkout**, update the existing reproducible host installation once:

```bash
./bin/slk host plan --config /root/.config/slk/host.env
./bin/slk host install --config /root/.config/slk/host.env
./bin/slk host verify --config /root/.config/slk/host.env
```

Use the actual root-only host configuration on other hosts. Do not run deployment
user writable source as root. The installer provides the standalone root-owned
release backup helper and a sudo rule allowing only:

```text
/usr/bin/systemctl start slk-release-backup.service
```

It grants no shell, arbitrary systemd unit, root execution of checkout code, or
read access to backup credentials. The fixed service validates a private release
request and the exact checkpoint payloads. The installer checks its sudoers file
with `visudo` before installing it. Existing Restic storage must already be
initialized. An unavailable helper or permission fails the update before changing
the running applications.

Use the pinned Node runtime and Git 2.38+. The updater can re-execute the matching
installed `/usr/local/lib/slk/node` or user-local Node binary automatically.
Production needs its existing rootless Podman/systemd/AppArmor setup. Preflight
requires 8 GiB free image-store space, 512 MiB available RAM and 4.5 GiB
available RAM plus swap before starting. No datastore image upgrade is part of an application
update.

## Update sequence

1. Run host preflight and start a journalled user service with an exclusive project
   update lock. The job survives an SSH disconnect. `KillMode=process` preserves
   application monitors when the runner finishes.
2. Fetch `origin/main`. Require a clean working tree, a fast-forwardable local main,
   no tracked private dotenv files, and refusal of main that is strictly older than the deployed revision. Squashed PRs
   and rebases are supported: approved main is authoritative, and deployed source
   is archived before switching.
3. Capture the actual configured application database, representative table counts,
   uploads, active frontend output, deployed source revision, private environment
   files, host config and application boot unit. Existing checkpoints are never
   overwritten. Row-count changes during the dump require a retry.
4. Ask the fixed root-owned service to back up that checkpoint to encrypted remote
   Restic storage and read back every payload to verify its checksum. Credentials
   never enter the deploy process. Keep five release snapshots in the separate
   `<application-tag>-release` scope, independently of the five nightly snapshots.
5. Restore the checksum-identical dump into a randomly named temporary database,
   compare municipality/election/paid translation-memory counts with the captured
   baseline, then drop only that temporary database. This automates verification
   of the off-host backup's exact bytes; periodic disaster recovery on a separate
   host remains an operator responsibility.
6. Check out and fast-forward main, synchronize submodules, install locked CLI
   dependencies and rebuild runtime images only when their tracked build inputs
   changed. Build/stage application images and fingerprinted frontend output while
   the old application keeps serving requests. The separate frontend builder has
   a 4 GiB memory / 8 GiB total memory-and-swap budget and a 3 GiB Node heap by
   default; `SLK_FRONTEND_BUILD_MEMORY_LIMIT` and `SLK_FRONTEND_BUILD_SWAP_LIMIT`
   configure its resource limits independently of the serving frontend.
7. Activate through the existing release coordinator: maintenance, saved previous
   output, application container replacement, read-only team preflight, YAML import, translation-worker
   provisioning, output switch and runtime audit. PostgreSQL, Redis and
   Meilisearch containers remain running.
8. Check real CMS-backed public JSON APIs through both loopback and the configured public HTTPS origin, plus both running revision labels. Application
   activation failures invoke the existing rollback; a failed post-activation read
   or revision check also rolls the application back. Backups remain available for
   operator-led database recovery; application rollback does not reverse arbitrary
   schema migrations.

Before switching revisions, the updater compares the active and incoming
`Frontend-Server.yaml` read fields. To retire a read, first remove its consumers
and list the exact `collection.field` in [retired-reads.json](../podman/release/retired-reads.json)
while retaining the grant. Deploy this compatible version to each environment
before removing the grant and the list entry. A literal `collection.*` matches
only a previous wildcard grant. The list never grants access. Review changes to
filters, field types and relations separately. Import also checks legacy team
merges and memberships before schema writes and rechecks during migration.

The updater compares the installed `/etc/caddy/application.caddy` digest with
the selected revision. A warning indicates drift or unreadable configuration.
Verify the host file and running configuration separately. This check never
installs configuration or reloads Caddy. Complete [production Caddy acceptance](#production-caddy-acceptance) for each release.

The five reads check layout pages, catalogues, Wahlcheck, organisation teams
and organisation members. Layout, catalogue and team lists must be populated.
Temporary network failures, selected HTTP failures and missing entries get
at most three attempts per route. Invalid JSON, incompatible shapes and
permission failures fail immediately. A rollback must pass the same loopback
reads before maintenance stops. If these fail, the frontend stops, maintenance
stays available and the operator must review schema and policy compatibility
before restoring service. No permissions are automatically broadened.

An already deployed main revision still selects main and checks public reads. Runtime
dotenv edits still use `slk stack restart frontend directus --env production`
under the selected host environment; they do not require a Git release.

## Progress and recovery

The command prints its user service name. Follow that job with:

```bash
journalctl --user -u SERVICE_NAME -f
```

Checkpoints and `stage.ok`, `activate.ok`, `rollback.ok`, `update.ok` records are
under `~/.local/state/slk-releases/release-REVISION/`. Failures retain their logs
and backups. Re-running uses a new revision-prefix tag rather than overwriting an
earlier attempt. Failed fetches, backup verification or builds do not stop the
live application. Never create `backup.verified` manually to bypass a failed
automatic check.

After changing runtime pins or root-owned backup code, update the reviewed host
installation as required. The updater does not grant itself new host privileges,
upgrade datastores, change gateway policy, or rewrite root-owned host services.

## Interrupted staging activation

Use this only for an authorised staging recovery after the fix has merged.
Confirm the failed tag and the prior active image labels, running maintenance,
absent frontend, original output volume and private homepage and block snapshots.
A completed activation, successful rollback or pending homepage rollback
requires separate investigation. Keep the original checkpoint intact.

The staging host must already recognise `--recover-from`. For an older updater,
as `deploy` in the clean staging checkout, set `REVIEWED_SHA` to the verified
full staging revision and run this one-time bootstrap under the update lock
for the configured project (shown here for the standard staging host).

```bash
(
  set -eu
  exec 9>"/run/user/$(id -u)/slk-podman/slk-podman-staging.update.lock"
  flock --nonblock 9
  test "$(git branch --show-current)" = staging
  test -z "$(git status --porcelain)"
  git fetch origin main staging
  test "$(git rev-parse origin/staging)" = "${REVIEWED_SHA:?}"
  git merge-base --is-ancestor origin/main origin/staging
  git merge --ff-only --no-overwrite-ignore origin/staging
  test "$(git rev-parse HEAD)" = "$REVIEWED_SHA"
  npm ci --prefix bin --ignore-scripts --no-audit --no-fund
)
```

From the workstation, use the reviewed staging checkout and substitute the
actual failed tag. The new revision must descend from the failed revision.

```bash
~/.local/bin/with-build-budget ./bin/slk deploy staging --local-build --recover-from release-8257b0026158
~/.local/bin/with-build-budget ./bin/slk check release --target staging --output brief
```

The updater verifies the checkpoint again after staging and copies the original
rollback material to a new release record. It cannot repair the old image if
that image already fails to start against the database. Leave maintenance
in place if recovery fails. Verify both running image labels, the five public
reads, the gateway digest and the release checks before promotion.
Recovery never installs gateway configuration.

## Production Caddy acceptance

The application updater runs as `deploy`. Keep privileged gateway changes separate.
Before accepting a release, record the following checks in its pull request.

1. Confirm the application revision matches the approved `origin/main` commit.
   Compare `git show HEAD:caddy/application.caddy | sha256sum` from the
   verified checkout with `sha256sum /etc/caddy/application.caddy` on production.
   Review the full diff if the digests differ. Resolve unreadable files, unexpected
   host changes or missing authorization before replacing anything. A matching
   digest still requires a live check. If the correct configuration is already
   active, go directly to step 4.
2. For an explicitly requested gateway change, back up the installed import
   with its ownership and permissions outside the import directory. Stage the
   reviewed file from that same commit beside the live import. Preserve the
   production entrypoint, TLS, ACME and GeoIP configuration. Validate a temporary
   copy of the entrypoint that imports the candidate. As the service user run
   `caddy validate --config "$candidate_entrypoint" --adapter caddyfile`
   with `candidate_entrypoint` set to the temporary copy’s absolute path.
3. Recheck that the installed files have not changed. Atomically replace only
   the approved import, preserving ownership and permissions. Validate
   `/etc/caddy/Caddyfile` as the service user, run `systemctl reload caddy` and
   check the service and installed digest.
4. Over public HTTPS, select a substantial current `/_nuxt/` JavaScript bundle
   and stylesheet from the page. Request each separately with
   `Accept-Encoding` set to `identity`, `gzip` and `zstd`. Check the selected
   encoding, `Vary: Accept-Encoding` on compressed responses, immutable caching
   and byte equality after decoding. Confirm the rule leaves HTML and
   `/api/public/wahlcheck` unchanged. Run the read-only
   [release checks](CHECKS.md#profiles) with
   `./bin/slk check release --target production` on an authorized production target.
5. If validation, reload or live checks fail after replacement, restore the
   saved import atomically, validate the restored entrypoint, reload and verify
   recovery. Keep acceptance open until the release passes. Application rollback
   does not restore the host gateway.

## Existing image migration

This optional task runs separately before activating the new frontend. It is
never part of the automatic schema import. Use a built, verified Directus image
of the intended release and the target's existing database and uploads volume.
The previous running image may lack the task. As the deployment user in the
matching checkout, set `NEXT_TAG` to that built image's release tag and
`HOST_ENV` to the target's absolute private host environment path.

```bash
run_image_migration() {
  SLK_PODMAN_TAG="${NEXT_TAG:?}" node bin/cli/host-environment.ts "${HOST_ENV:?}" \
    ./bin/slk stack compose --env production -- run --rm --no-deps -T \
    --entrypoint /usr/local/bin/slk-env directus \
    /directus/cli/node_modules/.bin/tsx /directus/cli/migrateWebImages.ts "$1"
}
run_image_migration --dry-run
```

The dry run decodes local JPEG, PNG and WebP files one by one. Review the
counts and any failed UUIDs. Missing files, nonlocal storage, malformed data,
format mismatches and unsupported images require operator review. Failures
produce a nonzero exit. Other formats are untouched.

Before applying, verify a matched off-host database and uploads backup, stop
writers and prevent concurrent deployments. Run the following in the same shell
during an authorized maintenance window.

```bash
run_image_migration --apply
run_image_migration --dry-run
```

Require zero failures and no remaining changes before activation. Repairs retain
file UUIDs, names, links, folder permissions and references. Through 5,000,000
bytes originals remain intact. Very wide or tall images get a bounded
`__slk_web` source. Larger inputs are replaced at the same path with an image
in the same format, at most 5,000,000 bytes and 2,560 pixels on the longest
edge. A replacement can require renewed approval for election artwork. The
task removes cached Directus derivatives for changed files.

Each file commits separately. After an interruption inspect the affected file
and any `.slk-*.previous` recovery copy, then rerun the dry run. Application
rollback cannot recover replaced originals. Restore the paired backup if needed.
After activation check direct downloads, sized WebP requests and restricted
file access with representative IDs.
