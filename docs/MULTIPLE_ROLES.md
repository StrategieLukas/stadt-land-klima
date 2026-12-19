# Multiple roles on one account

A person may belong to **zero or one local team**. A team can have many members, including its designated administrator. Teammates are meant to work on each other's drafts. Additional editorial duties must leave the person's team, colleagues and primary role unchanged.

This change enforces the membership limit and protects individual grants during configuration imports and exports. The [additional-role workflow](#adding-an-editorial-role) remains a proposal. Nobody receives new editorial rights during migration.

## Membership and migration

The [Studio field](../src/directus/schema/fields/directus_users/localteams.yaml) is optional. Its existing list format keeps the API, `$CURRENT_USER.localteams.localteam_id` filters, [registration](LOCALTEAM_REGISTRATION.md), invitations and per-membership mail preference compatible. A complete row in `junction_directus_users_localteams` represents membership. Removing a team or user can leave a null foreign key. Such rows grant no membership and do not prevent joining later.

[import-all.sh](../src/directus/cli/import-all.sh) runs the [membership migration](../src/directus/cli/migrateLocalteamMemberships.ts) in two stages.

1. Before schema and permission changes, check all complete links and `localteams.admin_id` together. Stop if a person points to different teams or duplicate rows differ in any stored attribute apart from ID. A fresh installation can proceed without the application tables.
2. After the YAML import, lock the two tables for writes and repeat the check. Keep the oldest ID of identical duplicates. Install a partial unique index on the user for complete links. Guard both the membership and administrator write paths, serializing them on the account. A transfer clears the previous team's mail opt-in. Repeat imports preserve valid IDs and preferences.

The existing unique `admin_id` designates the person who receives team mail automatically. It can be set before the founder's membership is written. When both links exist, they must agree. Neither a designated administrator nor an old editor record causes the migration to grant new membership. To move an administrator, clear the old designation before changing the membership. Review any retained editor records as part of the transfer.

### Rollout and recovery

- Back up the target database. Rehearse on a restored copy with the new CLI image. Run `/directus/cli/node_modules/.bin/tsx /directus/cli/migrateLocalteamMemberships.ts --preflight` in the configured CMS container. The check is read-only and reports conflicts without listing personal data.
- For conflicts, have the responsible team confirm the correct membership, administrator and mail choice. Reconcile through the existing administrative interfaces. Never select a team by row order or merge conflicting mail choices. Repeat preflight.
- Keep assignment changes paused during the configuration import. Use the normal importer from the repository root, for example `./bin/slk stack compose --env development -- exec directus /directus/cli/import-all.sh`. Compare assignments, admin IDs, opt-ins and direct grants with the backup. Verify a second import and check the anonymous permission set.
- A failure under the migration lock rolls back that transaction. Earlier importer steps may already have committed. Keep traffic off a failed upgrade, resolve the conflict and retry, or restore the pre-import backup. An application rollback alone leaves database guards installed. Keep the fixed role CLI for subsequent imports.

## Role import and export

Directus distinguishes three kinds of policy assignment using both nullable columns of `directus_access`.

| Recipient          | `role`  | `user`  |
| ------------------ | ------- | ------- |
| Named role         | Role ID | Null    |
| Individual account | Null    | User ID |
| Anonymous public   | Null    | Null    |

The former exporter grouped every null role under Public. A clean import then treated personal grants as unexpected public links and removed them. Replaying a contaminated export on a target with the same policy but no personal link could instead grant anonymous access. In an isolated Directus 11.17.4 reproduction, the old exporter wrote a personal policy into `public.yaml` and a clean import took the grantee from HTTP 200 to 403. The unsafe replay request was intercepted before writing. There was no observed anonymous disclosure.

[Role access](../src/directus/cli/tasks/shared/roleAccess.ts) now filters and verifies both recipient fields. [Export](../src/directus/cli/tasks/export/exportRoles.ts) excludes personal links and reserves the public filename. [Import](../src/directus/cli/tasks/import/importRoles.ts) rejects unexpected public policies, including old contaminated exports. Only the single Public policy or its fresh-install translation key is accepted. [Synchronization](../src/directus/cli/tasks/shared/syncRolePolicies.ts) only compares links for the requested recipient. [Orphan removal](../src/directus/cli/tasks/import/importPolicies.ts) stops if a policy absent from YAML still has a personal grant.

Before reusing an old export, compare its public definition and permissions with the maintained [role](../src/directus/roles/public.yaml) and [policy](../src/directus/policies/Public.yaml). Check affected accounts against an approved record of intended assignments. The fix cannot recover grants that an earlier import deleted. The [startup checks](../src/directus/cli/security/startupChecks.ts) independently verify actual public permissions after import.

## Where primary-role checks matter

Directus keeps one primary role in `directus_users.role`. A policy assigned to a person can allow an operation without changing that role. A role-name comparison answers a different question from an effective permission check.

| Check                                                                                                                                                                                                     | Consequence for one person with two duties                                                                                                                                                                                                                                      |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Local invitations](../src/directus/extensions/editor-manager/src/editorInvitations.ts) and [private rating documents](../src/directus/extensions/custom-slk-interfaces/src/rating-documents/endpoint.ts) | Non-admin callers need an active local primary role and the matching team. An editor with a team link and extra local permissions could still be denied. Documents also require an eligible rating. Keep these checks until each operation has an explicit, tested replacement. |
| [Roster and comments](../src/directus/policies/Lokalteam-Mitglied.yaml)                                                                                                                                   | The roster's email rule selects people whose primary role is `LokalteamMitglied`. Switching a member to editorial primary can hide their address. Comment reads follow the author's team, so review sensitive comment contexts before expanding editorial duties.               |
| [Allgemein dashboard](../src/directus/dashboards/Allgemein.yaml)                                                                                                                                          | The count selects primary `ErfolgsprojekteRedaktion` users. A local member with publishing rights through a personal policy will be missing from a count of everyone who can publish.                                                                                           |
| [Article-editor invitations](../src/directus/extensions/erfolgsprojekte-user-manager/src/endpoint/index.ts)                                                                                               | Planning staff and administrators control invitations. Article publishing alone must never authorize invitations.                                                                                                                                                               |
| [Sensitive-access checks](../src/directus/cli/security/startupChecks.ts)                                                                                                                                  | Assigning the whole editorial bundle directly includes [tour access](../src/directus/policies/SuccessProjectTour-Editor.yaml) to `directus_roles`. The startup allowlist does not permit that direct user grant.                                                                |

[Draft sharing](../src/directus/policies/Erfolgsprojekte-Contributor.yaml) follows the author's current team. Teammates can read, edit and delete unpublished contributions within the existing rules. Contributors cannot publish. Changing teams also changes which colleagues share the author's drafts. Review that effect during a transfer.

### What worked locally

On isolated Directus 11.17.4, a `LokalteamMitglied` with the individual `Erfolgsprojekte-Redaktion` policy could publish a different team's article. Their primary role stayed local. Requests for the other team's member email, a cross-team invitation and an article-editor invitation returned HTTP 403. A teammate could edit the member's draft. A contributor from the other team could neither read nor change it.

The same account retained its individual grant and mail choice through two full configuration imports. Revoking the grant denied access to the other team's draft and denied publication on the next request with the same credentials. Local editing still worked. This exercise used disposable accounts and the existing broad editorial policy. It did not enable a grant workflow or verify deployed databases.

## Adding an editorial role

Start with a local member who also edits Erfolgsprojekte. Keep the local primary role so invitations and rating documents continue working. Keep the reverse combination disabled until its role checks have equivalent, tested authorization.

1. Define a narrow policy for editing and publishing articles. The [existing editorial policy](../src/directus/policies/Erfolgsprojekte-Redaktion.yaml) also permits deletion and organisation management. Approve those powers separately. Preserve shared drafts and the existing full editorial role.
2. Add an administrator-only action for an existing active human account in the [role management module](../src/directus/extensions/erfolgsprojekte-user-manager/src). Resolve approved combinations on the server. Reject arbitrary policy IDs, self-grants, service users and incompatible roles. Keep the [Wahlcheck and compliance boundaries](../PROJECT_DECISIONS.md#cms-configuration-and-roles). Preserve invitation and resend rules.
3. Serialize changes per account. Record actor, subject, reason, time and the policy links owned by each grant. Make retries safe. Revoke only managed links no other duty needs. Retain pre-existing rights and invalidate affected sessions. Check the next request from an already open tab.
4. Test both removal orders. Removing editorial access retains the team and shared drafts. Removing the team and any admin designation retains separately granted publishing rights. Neither change should reset credentials or change consent. Test unrelated ratings, contacts, invitations, tours and anonymous access. Pilot one account, then revoke and verify the original access before expanding.

## Regression checks

- [CLI tests](../src/directus/cli/tasks/cli.test.ts) exercise recipient classification, exact attachment writes, reserved filenames, contaminated input and orphan cleanup. The [bootstrap test](../bin/test_suite/src/bootstrapRuntime.ts) also checks a personal editorial grant through a real export and two imports.
- [Database tests](../src/directus/cli/integration/localteamMemberships.test.ts) use `SLK_TEAM_TEST_DATABASE_URL` on a disposable PostgreSQL instance. They cover conflict rollback, duplicate cleanup, repeat imports, concurrent writes, transfers and rejoining.
- The [full development flows](../FEATURES.md#test-references) cover registration (REG), membership and invitations (USR), ratings (RAT) and shared editing and publication (EPI). Include these explicitly alongside the default readiness profile.
