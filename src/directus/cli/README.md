# Directus configuration CLI

The maintained CLI targets the project's pinned Directus **11.17.4**. It runs
inside the Directus container with the private `CLI_DIRECTUS_STATIC_TOKEN`.
Architecture, role boundaries and version decisions are in
[PROJECT_DECISIONS.md](../../../PROJECT_DECISIONS.md).

## Import and export

For normal code-first application configuration use the repository launcher from
the root (include the actual environment/storage overrides when necessary):

```bash
./bin/slk cms import --env development
```

That launcher checks types, preserves/transfers supported legacy tour data before
schema removal, imports configuration in order, installs translation outbox
triggers and seeds maintained native content idempotently. Keep those preflights
for fresh/restored databases. The wrapper also links legacy editor records before
removing the duplicate email field. The raw `import:all` command does not include
these application-specific steps.

Complete imports validate the roles and policies together before applying the snapshot.
Duplicate names anywhere in the corresponding YAML tree stop the import. Include
the explicit Public role and its single Public policy with both `admin_access`
and `app_access` set to `false`. A partial roles-only import can omit Public when orphan removal is disabled.

Inside the container, inspect commands and defaults with:

```bash
./directus-cli --help
./directus-cli import:all --help
./directus-cli export:all --help
```

| Command                                        | Purpose                                                                                                                      |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `import:all [src]`                             | Sequential schema, policies/roles, flows, presets, translations, settings and dashboards; defaults to the current directory. |
| `export:all [dest]`                            | Export portable configuration to the selected base directory.                                                                |
| `import:<kind> [src]` / `export:<kind> [dest]` | Work with schema, policies, roles, flows, presets, translations, settings or dashboards individually.                        |
| `import:roles-and-policies [src]`              | Import policy definitions before attaching them to roles.                                                                    |
| `auth:set-token`                               | Configure the CLI administrator credential.                                                                                  |

Policies contain permissions; roles reference policies by their exact names.
Role parent/children references also use names rather than instance UUIDs. New
website access belongs in the scoped private service policy plus a checked Nuxt
route; never broaden public-role permissions. A missing policy means import order
or references need fixing, not that permissions should be granted elsewhere.

Options depend on the command; use its `--help`:

- `-v`, `--verbose`: additional progress.
- `-f`, `--force`: overwrite existing entries where supported.
- `-r`, `--remove-orphans`: remove entries absent from input; review the source
  inventory first. Missing/malformed source directories fail rather than erase data.
- `-c`, `--clear`: clear exported files where supported. Policy exports always
  clear their YAML destination first; use a dedicated export directory.

Example role file:

```yaml
name: Editor
icon: edit
parent: null
children: []
policies:
  - Editor Policy
```

Exports/imports validate YAML shapes and resolve operation references/layout
coordinates. Mutations are awaited and failures propagate. Multi-request imports
are not universally transactional; keep recoverable backups before applying a
configuration snapshot.

Runtime mounts are read-only. Set a token through authenticated CMS administration
and edit the private host dotenv file for container deployments. `auth:set-token`
requires a writable local `.env` and refuses before rotating the account when it
cannot persist the result; it is not a writer into a read-only runtime mount.

## Development and checks

Implementation is TypeScript; `index.mjs` is the minimal executable bootstrap
using the locked tsx runtime. Mounted source changes are available inside the
container. Install with `npm ci --include=dev`.

```bash
npm run typecheck
npm test
```

The compiler checks strict NodeNext and source inclusion; `build` enforces that
gate. Tests cover commands, failure propagation and negative compiler/build probes.
`test:integration`, `test:tour-migration` and `test:database-role` require disposable
CMS/database environments. Run writable fixture profiles serially. Container
startup/import orchestration refuses compiler failures before administrative work.

## Organisation teams

The configuration importer runs `migrateOrganisationTeams.ts` after the YAML
schema and translation triggers. It renames legacy teams, consolidates duplicate
records and creates missing teams from `contents/organisation_teams.yaml`
before moving memberships. It verifies all target links before clearing each
legacy assignment. It retains existing jobs even when the target hides jobs.
New links require an eligible team. Re-imports respect edited memberships.

When the board and treasurer have different public email addresses, the board
keeps its primary address. The treasurer address becomes a contact labeled
with the former team name. Existing labels are preserved.

Back up before import. Pause edits during the upgrade. Other email conflicts,
invalid addresses during that merge, conflicting descriptions, more than 20
merged contacts, malformed membership lists or missing targets roll back the
team transaction. Reconcile the reported records with the original content and
rerun the importer. Earlier schema steps are separate. If an earlier importer
already discarded assignments, recover those values from a pre-upgrade backup.

For database regressions, set `SLK_TEAM_TEST_DATABASE_URL` to a disposable
PostgreSQL database with schema creation privileges. Run from `src/directus/cli`
in a checkout that includes the export SQL. Each test uses a unique schema.

```bash
node_modules/.bin/tsx --test --test-concurrency=1 integration/organisationTeams.test.ts integration/teamExport.test.ts
```

## Migrating rating catalogues

`node index.mjs migrate <old> <new>` prompts before copying ratings between
published measures with the same stable measure identifier and local team. For
measures requiring a new rating, it carries only internal notes, current progress
and sources; otherwise it carries the full assessment. A source becomes a draft
only after the matching destination copy is confirmed.

Back up the database first. The migration checks all matches before writes and
refuses missing or ambiguous destinations and conflicting existing work. Archived
sources remain unchanged. Updates check the original rating snapshots to detect
edits during the migration. A failure stops the run and reports safe record IDs
and confirmed counts; review those records before retrying. A retry preserves
populated destinations with the same research when their sources are already
drafts. There is no cross-request transaction: an interrupted run can leave a
confirmed destination copy with its source still published, which a retry can
finish if the destination still matches. Keep editing paused during migration.

Run `npm test` for compiler, source-coverage, migration regression and CLI gates.

### Refresh local climate groups

Run the catalog refresh from the checkout using the CLI operator credential and
a website origin that can resolve Stadt.Land.Zahl areas. Run one refresh at a
time per source. Review each source about twice a year.

```bash
node --env-file=src/directus/.env --import ./src/directus/cli/node_modules/tsx/dist/loader.mjs \
  src/directus/cli/importLocalGroups.ts --source fff
```

Set `FRONTEND_DIRECTUS_URL` to the Directus origin and `LOCAL_GROUP_AREAS_URL` to
the website origin when running outside the Compose network. Sources are `fff`,
`ffb` and `localzero`. Preview the additions, changed source entries, unresolved
rows and missing entries before repeating the command with `--apply`. The latter
creates drafts for new groups with a usable link and refreshes source snapshots.
Review possible duplicates across networks, stale links, and unresolved coverage
in Directus. Published fields, logos, assignments and status remain editor-owned.

Use `--mapping mapping.json` for reviewed ARS matches. The JSON object maps partner
entry keys from the report to ARS strings. Use `--input export.json` for a reviewed
export with an array of `{ "key", "name", "url", "place", "state", "ars" }` records.
Use JSON null for an unavailable field. Place, state and ARS can be omitted. For
district chapters, review coverage manually and add each municipality in Directus.

Save a draft without a logo. Before publishing, upload the approved image in
the logo field or select an existing PNG, JPEG, WebP or SVG from `local_group_logos`.
Replace a logo by selecting another approved file. Editing the shared file
itself changes it for all groups using it.

Three hidden admin fields describe imported entries. `source_key` combines
the provider with its stable entry identifier. `source_snapshot` holds the last
observation for comparison. `source_seen_at` records when the importer last
saw the entry. Manual groups need none of them. Refreshing an import leaves
editorial fields, logo and assignments untouched.

To add an
independent initiative, create it in **Lokale Klimagruppen** and add its coverage
under **Einsatzorte** using the Stadt.Land.Zahl place picker or a known ARS. For an
existing CMS municipality, its local group picker uses the saved ARS. Assignments
made in the picker are saved immediately.

## NRW 2027 campaign draft

After the frontend knows the campaign bundles and the translations have been
imported, invoke the opt-in task from this directory in the configured CLI
environment. Set `CAMPAIGN_EDITOR_EMAIL` to the intended active website editor
and supply the usual private CLI credential and `FRONTEND_DIRECTUS_URL`.

```bash
node --import tsx prepareNrwCampaign.ts
```

The task compares the existing page to the reviewed original HTML and refuses
changed sources, unpublished pages, existing blocks or editor states. It creates
one owner-specific draft based on the current publication revision. The regular
CMS import never runs this task. Only on a loopback development endpoint, append
`--local-fixture` to initialise a missing page with its original public HTML.

Open the printed preview URL and use **Interner Login** with the draft owner's
website account. The separate Directus Studio login does not establish a website
session. In the German block picker, start with **Kampagnengeschichte** and add
**Kapitel** inside it. Add **Kampagnenkarte**, **Bewertungsdiagramm** and
**Aktionslink** as needed. Use
`?blokkliEditing=<page UUID>` on the same slug to edit. The three quotation
slots stay empty until the team supplies approved words and names. Verify
the displayed municipality, unmodified grant credit, and workshop mail routing
before editorial publication. Discarding the draft retains the original HTML.
