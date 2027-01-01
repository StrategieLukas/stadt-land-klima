# Multiple roles on one account

A person may belong to **zero or one local team**. A team can have many members, including its designated administrator. Teammates are meant to work on each other's drafts. Additional editorial duties must leave the person's team, colleagues and primary role unchanged.

This change enforces the membership limit and protects individual grants during configuration imports and exports. Use the [existing user profile](#adding-an-editorial-role) to assign approved duties. The migration grants no new policies.

## Membership and migration

The [Studio field](../src/directus/schema/fields/directus_users/localteams.yaml) is optional. Its existing list format keeps the API, `$CURRENT_USER.localteams.localteam_id` filters, [registration](LOCALTEAM_REGISTRATION.md), invitations and per-membership mail preference compatible. A row in `junction_directus_users_localteams` requires both a user and a team. Unlinking a membership or deleting either parent removes just the corresponding junction rows and their mail preferences. The other parent survives. The hidden junction collection shows the two linked records as read-only fields to people who already have access.

[import-all.sh](../src/directus/cli/import-all.sh) runs the [membership migration](../src/directus/cli/migrateLocalteamMemberships.ts) in three stages.

1. Before schema and permission changes, check all complete links and `localteams.admin_id` together. Stop if a person points to different teams or duplicate rows differ in any stored attribute apart from ID. A fresh installation can proceed without the application tables.
2. Before applying the required foreign keys, lock the membership and local team tables and repeat the conflict check. Delete only legacy rows with a null user or team. A row that looks blank in older Studio versions may still have both keys. The old junction layout hid both fields.
3. After the YAML import, lock the two tables for writes and repeat the check. Keep the oldest ID of identical duplicates. Install a partial unique index on the user for complete links. Guard both the membership and administrator write paths, serializing them on the account. A transfer clears the previous team's mail opt-in. Repeat imports preserve valid IDs and preferences.

The existing unique `admin_id` designates the person who receives team mail automatically. It can be set before the founder's membership is written. When both links exist, they must agree. Neither a designated administrator nor an old editor record causes the migration to grant new membership. To move an administrator, clear the old designation before changing the membership. Review any retained editor records as part of the transfer.

### Rollout and recovery

- Back up the target database. Rehearse on a restored copy with the new CLI image. Run `/directus/cli/node_modules/.bin/tsx /directus/cli/migrateLocalteamMemberships.ts --preflight` in the configured CMS container. The check is read-only and reports conflicts without listing personal data.
- For conflicts, have the responsible team confirm the correct membership, administrator and mail choice. In Studio, check **Local team membership** on the user profile and **Admin** on each local team, including drafts. The separate **Teams** field controls organisation teams. Save each changed record. Never select a team by row order or merge conflicting mail choices. Repeat preflight.
- Keep assignment changes paused during the configuration import. Use the normal importer from the repository root, for example `./bin/slk stack compose --env development -- exec directus /directus/cli/import-all.sh`. Compare assignments, admin IDs, opt-ins and direct grants with the backup. Verify a second import and check the anonymous permission set.
- A failure under the migration lock rolls back that transaction. Earlier importer steps may already have committed. Keep traffic off a failed upgrade, resolve the conflict and retry, or restore the pre-import backup. An application rollback alone leaves database guards installed. Keep the fixed role CLI for subsequent imports.

## One local role and administrator succession

Founders and joiners share `LokalteamMitglied`. To change leadership, select an existing active member in the team's `admin_id` field. Keep that person's primary role and verification unchanged. Review an unverified leader before enabling invitations. The municipality stays linked to the team. Its historical creator and publication settings stay unchanged.

Before role removal the [migration](../src/directus/cli/localteamRoles.ts) checks that the legacy `LokalteamAdmin` role inherits from the member role and has no separate policies or children. Review unexpected configurations before continuing. The importer moves existing accounts to the member role under lock. It preserves team links, personal policies, verification and mail choices. Back up these assignments and pause account changes through the full import. Use `import-all.sh` for the upgrade. A rollback to two roles requires the saved primary-role assignments.

Deleting a designated administrator transfers leadership inside the same database transaction. Directus runs its deletion filter before that transaction, so the importer installs a PostgreSQL trigger. It selects active members of the same team, including editorial accounts holding the local base policy. The latest recorded successful login wins. Members with no retained login come last, with the account ID breaking ties. The successor keeps their own verification. If nobody qualifies, the administrator field stays empty. The municipality, team and ratings remain intact. The existing user deletion event refreshes mail forwarding. This mechanism never initiates deletion or suspension.

## Role import and export

Directus distinguishes three kinds of policy assignment using both nullable columns of `directus_access`.

| Recipient          | `role`  | `user`  |
| ------------------ | ------- | ------- |
| Named role         | Role ID | Null    |
| Individual account | Null    | User ID |
| Anonymous public   | Null    | Null    |

The former exporter grouped every null role under Public. A clean import then treated personal grants as unexpected public links and removed them. Replaying a contaminated export on a target with the same policy but no personal link could instead grant anonymous access. In an isolated Directus 11.17.4 reproduction, the old exporter wrote a personal policy into `public.yaml` and a clean import took the grantee from HTTP 200 to 403. The unsafe replay request was intercepted before writing. There was no observed anonymous disclosure.

[Role access](../src/directus/cli/tasks/shared/roleAccess.ts) now filters and verifies both recipient fields. [Export](../src/directus/cli/tasks/export/exportRoles.ts) excludes personal links and reserves the public filename. [Import](../src/directus/cli/tasks/import/importRoles.ts) rejects unexpected public policies, including old contaminated exports. Only the single Public policy or its fresh-install translation key is accepted. [Synchronization](../src/directus/cli/tasks/shared/syncRolePolicies.ts) only compares links for the requested recipient. [Orphan removal](../src/directus/cli/tasks/import/importPolicies.ts) stops if a policy absent from YAML still has a personal grant.

The importer checks all role and policy names across nested YAML files before applying a complete snapshot. Duplicate names stop the import. Complete imports and role orphan removal require an explicit Public role. A complete snapshot must include its referenced policy with neither Studio nor administrator access. A partial roles-only update without orphan removal may omit Public.

Before reusing an old export, compare its public definition and permissions with the maintained [role](../src/directus/roles/public.yaml) and [policy](../src/directus/policies/Public.yaml). Check affected accounts against an approved record of intended assignments. The fix cannot recover grants that an earlier import deleted. The [startup checks](../src/directus/cli/security/startupChecks.ts) independently verify actual public permissions after import.

## Adding an editorial role

Directus has one primary role per account. An administrator can [assign policies directly to a user](https://directus.com/docs/guides/auth/access-control). The permissions add to those from the primary role and its parents. Use the existing user profile for an active account. The separate [invitation features](../src/directus/extensions/erfolgsprojekte-user-manager/src/endpoint/index.ts) still control new accounts and resends.

1. For a local member or local administrator, keep `LokalteamMitglied` and the existing team. Check the person's current policies and intended responsibilities.
2. In Studio, open the user. Under **Policies** choose **Add Existing** (**Vorhandene hinzufügen**), select **Erfolgsprojekte-Redaktion** and save. This [policy](../src/directus/policies/Erfolgsprojekte-Redaktion.yaml) grants editorial access across teams, including deletion and organisation management. Grant it only when those powers are intended. Someone who should only contribute drafts already has that access through their team.
3. Check publication with the account and confirm that team access is unchanged. For removal, unlink only that personal policy. Check the next request in an existing session. Any equivalent grant from another source still applies.

The complete `ErfolgsprojekteRedaktion` role includes a separate [tour policy](../src/directus/policies/SuccessProjectTour-Editor.yaml) with access to `directus_roles`. Copying the whole bundle onto a profile fails the sensitive-access check. Publication alone gives no authority to invite other editors. Keep the existing planning and administrator restrictions, [Wahlcheck and compliance boundaries](../PROJECT_DECISIONS.md#cms-configuration-and-roles), and service identities separate.

### An existing editor joins a team

Keep the primary role `ErfolgsprojekteRedaktion`. Assign one team in the profile and grant only the reviewed duties below. The base policy includes team comments, municipality updates and preview access. Check those responsibilities before granting it.

| Duty                                 | Personal policies                                                                                                 |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| Local work and roster                | `Lokalteam-Mitglied`                                                                                              |
| Invite members of that team          | Base policy plus `Lokalteam-Einladung-Mitglieder`, profile verification and designation as the team administrator |
| Work on ratings and private evidence | Base policy plus `Lokalteam-Bewertung`                                                                            |

Remove team policies when duties end. Reconcile the membership, admin designation and editor records separately. A policy left in place can apply again when the person joins another team. Recheck both the former team's data and unrelated editorial access.

The [startup check](../src/directus/cli/security/startupChecks.ts) accepts personal sensitive rules for this combination only on an editorial primary account. The membership and invitation policies must match the maintained fields, filters, validation and presets. This check runs at startup. Directus administrators remain responsible for reviewing grants when they save a profile. Deploy the fixed CLI, extensions and YAML together before using these combinations. Older startup checks reject direct local grants and the old importer can remove personal grants.

The release process checks the incoming YAML against the existing database before import. Rehearse future changes to these sensitive rules with a copy that includes personal grants. If the old rules differ, record and remove the affected direct links before the upgrade and restore approved links after verification. Use a rollback image that accepts the existing grants or remove those links before rollback.

## How the four checks work

The [local access check](../src/directus/extensions/shared/localteamAccess.ts) requires an active account, a matching team link, the local base policy and the relevant action permission. It considers the caller's role hierarchy and their own direct assignments. The supported non-administrator roles are `LokalteamMitglied` and `ErfolgsprojekteRedaktion`. Shared links cannot use these operations.

| Check                                                                                                         | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Local invitations](../src/directus/extensions/editor-manager/src/editorInvitations.ts)                       | The caller needs the invitation policy, `verified = true` and the selected team’s `admin_id` pointing to their account. The hook checks these before any account creation or email, including for administrative callers. The server creates an ordinary member. Existing limits on user references and internal comments remain.                                                                                                   |
| [Private rating documents](../src/directus/extensions/custom-slk-interfaces/src/rating-documents/endpoint.ts) | The caller needs rating access for that team and that rating. Writes also require update access. The original team, published measure and visible current catalogue must match.                                                                                                                                                                                                                                                     |
| [Roster contacts](../src/directus/policies/Lokalteam-Mitglied.yaml)                                           | An active, verified viewer with local membership access can see the first name, last name and email of every active teammate, including the team administrator. The read-only Studio roster adds verification and the leader label for active teammates. Only the viewer needs verification. Full administrators see all linked accounts and inactive states. Other viewers cannot see pending or suspended accounts in the roster. |
| [Allgemein dashboard](../src/directus/dashboards/Allgemein.yaml)                                              | Count distinct linked users for local membership. Count each account assigned the editorial policy once across direct, primary and inherited grants. These are assignment counts across account statuses. Only administrators and authorized planning staff can request the [fixed editorial total](../src/directus/extensions/community-activity/src/endpoint/editorCount.ts). No grant records are returned.                      |

[Draft sharing](../src/directus/policies/Erfolgsprojekte-Contributor.yaml) follows the author's current team. Teammates can read, edit and delete unpublished contributions within the existing rules. Contributors cannot publish. Changing teams also changes which colleagues share the author's drafts. Team comment visibility follows the author, so include comments in transfer reviews.

## Regression checks

- [CLI tests](../src/directus/cli/tasks/cli.test.ts) exercise recipient classification, exact attachment writes, reserved filenames, contaminated input and orphan cleanup. The [bootstrap test](../bin/test_suite/src/bootstrapRuntime.ts) also checks a personal editorial grant through a real export and two imports.
- [Database tests](../src/directus/cli/integration/localteamMemberships.test.ts) use `SLK_TEAM_TEST_DATABASE_URL` on a disposable PostgreSQL instance. They cover conflict rollback, duplicate cleanup, repeat imports, concurrent writes, transfers and rejoining.
- [Startup tests](../src/directus/cli/tasks/startupChecks.test.ts) exercise the reviewed personal rules and reject other roles, mismatched filters, broader fields and changed policy flags.
- The [full development flows](../FEATURES.md#test-references) cover registration (REG), roster visibility and invitations (USR), private rating documents (RAT), dashboard totals (EPA) and shared editing and publication (EPI), including grants and revocations in existing sessions. Include these explicitly alongside the default readiness profile.
