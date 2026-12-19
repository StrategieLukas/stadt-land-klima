# Multiple roles on one account

**A person can belong to at most one local team and hold several roles.** Keep one account, one primary Directus role and the existing team link. Represent each approved additional role with a set of policies assigned to that user. The first proposed combination is an ordinary local-team member who also edits and publishes Erfolgsprojekte.

This is an implementation plan. The CLI defect below was reproduced locally and needs a separate fix before enabling additional roles.

## What changes for a member

Lea signs in with her existing account. An administrator grants her article editing. She can now publish a success story about another municipality. She still cannot change that municipality's ratings, read its team roster or invite its members. Her teammates keep their existing permissions.

| Action                                                | Local-team access                         | Article access                                               |
| ----------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------ |
| Start as `LokalteamMitglied`                          | Own team only                             | Contribute drafts                                            |
| Add article editing                                   | Unchanged                                 | Edit and publish across municipalities                       |
| Revoke article editing                                | Unchanged                                 | Return to contributor rights, including existing team drafts |
| Remove team membership while editing is still granted | No team access                            | Keep article editing                                         |
| Attempt to add a second team                          | Reject without changing the existing link | Unchanged                                                    |

Test both removal orders. Neither action deletes the account, resets a password, changes consent or grants a replacement role.

## Confirmed blocker in role import and export

On 19 December 2026, the project's unmodified role commands at `9e9ff451` were tested with Directus 11.17.4 and PostgreSQL 17.11 in an isolated local instance. Two synthetic users shared one named role. Only one received a direct policy, `FixtureDuty`, to read a test folder. A clean export taken before the grant served as the import baseline.

### Why the CLI confuses users with the public

Each `directus_access` row ties a policy to a recipient. The two nullable columns must be read together.

| Recipient          | `role`  | `user`  |
| ------------------ | ------- | ------- |
| Named role         | Role ID | Null    |
| Individual account | Null    | User ID |
| Anonymous public   | Null    | Null    |

[Role export](../src/directus/cli/tasks/export/exportRoles.ts) requests only `role,policy` and groups all null roles under Public. [Role import](../src/directus/cli/tasks/import/importRoles.ts) passes a null role ID for Public. [Policy synchronization](../src/directus/cli/tasks/shared/syncRolePolicies.ts) then selects every null-role row and deletes attachments absent from the public list. In the test, filtering only on null role returned two rows. Requiring a null user as well returned just the one public row.

### What happened locally

| Operation                                                   | Result                                                                                                                                                                                                                                                             |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Grant the extra policy                                      | The recipient's folder request changed from HTTP 403 to 200. The other member and anonymous visitor still received 403.                                                                                                                                            |
| Run `export:roles` into an empty directory                  | The generated `public.yaml` listed `FixtureDuty` alongside the built-in public policy. Export itself changed no permissions.                                                                                                                                       |
| Import only the named role                                  | The individual grant survived.                                                                                                                                                                                                                                     |
| Run `import:roles` with the clean baseline including Public | The command succeeded but deleted the individual grant. The recipient received 403 again. The primary role, named role policies and actual public attachment stayed unchanged. A second import gave the same result.                                               |
| Replay the incorrect export with writes intercepted         | While the personal link existed, the importer treated it as already attached. With the policy still defined but the personal link absent, it attempted to attach it with a null role and no user. The test blocked that request. Anonymous access remained denied. |

**The confirmed effects are an incorrect export and silent loss of access.** Importing that export elsewhere could make a policy public if the target has the policy definition but no matching personal link. The test simulated that target state in the same disposable database. It intercepted the outgoing request before Directus received it. The [full export](../src/directus/cli/tasks/export/index.ts) and [full import](../src/directus/cli/tasks/import/index.ts) call the same role functions. The reproduction ran the role commands directly.

A separate read-only copy of the stopped development database had **zero direct user grants** and one public attachment. Its file and folder read actions, fields and filters matched the checked-in [Public policy](../src/directus/policies/Public.yaml). The sample also had no accounts attached to more than one team, including designated owners. This snapshot cannot establish whether a previous import removed a grant. Staging and production were outside the investigation.

The [release script](../podman/release/run.sh) runs [startup checks](../src/directus/cli/security/startupChecks.ts) after importing. The public check correctly requires both columns to be null. The permission check rejected the test folder rule and public article reads locally. It cannot prevent the earlier write or recover a deleted individual grant.

## Implementation order

### 1. Fix the CLI independently

- Read and validate `id,role,user,policy` in the [access response schema](../src/directus/cli/tasks/shared/models.ts). Require explicit recipient fields. Reject missing fields or a row with both IDs set before writing. Use one classification function for import and export.
- Filter by null user for all role operations. For Public, also require a null role. For a named role, require its exact ID. Check returned rows before comparing or deleting links. Never serialize user assignments into role YAML.
- Refuse unexpected public policy names **before** applying changes. Preserve [the existing public role](../src/directus/roles/public.yaml) and its permissions. Review [orphan cleanup](../src/directus/cli/tasks/import/importPolicies.ts) separately. It selects non-admin policies missing from YAML for removal, so every grantable policy needs a maintained definition and a check for live assignments before retirement.
- Extend [CLI tests](../src/directus/cli/tasks/cli.test.ts) to assert exact `/access` operations. The existing named-role test checks that `/users` was untouched, which misses deletion through `/access`. Repeat the fixture above, including the case where a policy belongs to both a role and a person. Require a clean export, identical grants after two full imports, unchanged anonymous access and no unexpected writes on a second target. Keep [startup tests](../src/directus/cli/tasks/startupChecks.test.ts) strict.

### 2. Preserve one team and separate editorial work

- Leave [registration](LOCALTEAM_REGISTRATION.md), existing-account conflicts, invitations and mail preferences intact. A role grant never writes to `editors`, `localteams.admin_id` or `junction_directus_users_localteams`. Keep team membership optional for accounts without local duties.
- The [Studio field](../src/directus/schema/fields/directus_users/localteams.yaml) accepts a list. The [junction user field](../src/directus/schema/fields/junction_directus_users_localteams/directus_users_id.yaml) has no uniqueness rule. The local copy had no unique membership index on the user. Check existing links and designated administrators for conflicts before enforcing a single complete membership per user. Reject conflicting writes, including nested and concurrent writes, with a server check and an importer-managed unique index on the user for complete links. Require any designated administrator's membership to agree with the team. Report conflicts for review without deleting data. Check account editing after leaving a team because Studio currently marks membership as required for both local roles.
- [Article contributor rules](../src/directus/policies/Erfolgsprojekte-Contributor.yaml) use the author's current team for draft reads, edits and deletion. This matters even with one team. Lea's colleagues could otherwise edit or delete a draft she creates for the editorial team. Mark editorial work explicitly at creation. Default mixed-role authors to editorial drafts and offer a deliberate team contribution action. Enforce the distinction on the server for creator, teammate and related-record access. Prevent ordinary edits from changing it. Preserve published reads and existing team drafts. Review ambiguous older drafts before granting access.
- [Team comment reads](../src/directus/policies/Lokalteam-Mitglied.yaml) also follow the author. Gate comments on the target item and its visibility, including direct and nested reads. Test that editorial comments remain private and former editors lose access to editorial drafts they authored.

### 3. Add a controlled way to grant and revoke roles

[Directus policies are additive](https://directus.com/docs/guides/auth/access-control). Keep `directus_users.role` unchanged. Define a small catalogue of additional roles, each with allowed primary roles, policy names, incompatible combinations and who may grant it. Test the combined permissions for each combination. A role selector in the interface cannot restrict the permissions the server grants.

#### Pilot permissions

[Local members](../src/directus/roles/LokalteamMitglied.yaml) already have contributor rights. Propose a separate policy for creating, reading, editing and publishing articles. List fields and relations explicitly. The [full editorial role](../src/directus/roles/ErfolgsprojekteRedaktion.yaml) also covers [deletion, organisations and submitter details](../src/directus/policies/Erfolgsprojekte-Redaktion.yaml) and [tour editing](../src/directus/policies/SuccessProjectTour-Editor.yaml). Keep these additional powers out of the pilot. Existing full editors retain their access.

1. Add an administrator-only action for an existing active account in the [role management module](../src/directus/extensions/erfolgsprojekte-user-manager/src). Show what the person gains or retains. Keep the existing invitation and resend rules. Planning staff retain their invitation workflow. An invitation cannot elevate an existing account.
2. Resolve a fixed role key to approved policies by unique name on the server. Reject arbitrary policy IDs, self-grants, inactive users, service identities, administrator access and incompatible roles. Check inherited and direct policies. Preserve the [project's role boundaries](../PROJECT_DECISIONS.md#cms-configuration-and-roles), especially Wahlcheck category restrictions and compliance reviewer isolation.
3. Serialize changes per account. In one transaction use Directus services to add missing user-policy links and record which grant owns each link. Keep a private audit of actor, subject, role, time and outcome. Retries must be harmless. Revoke only links created by this workflow that no other grant needs. Preserve inherited and pre-existing access. Recheck eligibility on suspension, reactivation and primary-role changes.
4. Enforce permissions with personal credentials. Refresh or invalidate affected sessions and confirm revocation on the next request, including an open Studio tab. Preserve [consent and session controls](../PROJECT_DECISIONS.md#sessions-and-credentials), rate-limit changes and provide German, English and Italian labels.

#### Other combinations to review

- The [dashboard](../src/directus/dashboards/Allgemein.yaml) counts primary editorial roles. Label that count clearly or count distinct people with effective editorial access. Keep assignment details private.
- An editor who later joins a team needs a separate compatibility check. The [invitation hook](../src/directus/extensions/editor-manager/src/editorInvitations.ts), roster policy and private rating document endpoint on `staging` check primary role names. A team link alone would leave gaps. Check membership and the specific permitted action together before supporting this direction.
- The startup guard rejects direct assignments for sensitive collections, including the `directus_roles` read in the tour policy. Keep unsupported combinations disabled. Review narrower policies individually and retain the startup guard.

### 4. Verify and roll out

| Coverage to extend                                                                                                                 | Required evidence                                                                                                                                                                                       |
| ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Registration and team flows](../FEATURES.md#test-references) · REG, USR and RAT                                                   | One account, at most one team, unchanged mail choices, verification and rating rights. A second team and unrelated private data stay inaccessible.                                                      |
| [Role invitations](../bin/test_suite/src/roleInvitations.test.ts), EPI and EPA                                                     | Test [the member scenario](#what-changes-for-a-member) in both removal orders. Verify saved changes, peer isolation, denied publishing after revocation, retries and unchanged full-editor permissions. |
| [Editor sessions](../bin/test_suite/src/flows/editorSessionFlow.ts) and [tour flow](../bin/test_suite/src/flows/tourSeriesFlow.ts) | Old sessions cannot retain revoked access. Article editing grants no tour, general website publishing or administrative privileges.                                                                     |

Ship the importer fix and regression tests first. Rehearse on restored data with the new grants disabled. Apply schema and policy YAML through `./bin/slk cms import --env development`. Update [project decisions](../PROJECT_DECISIONS.md) and [feature coverage](../FEATURES.md) with the actual behavior. Check Studio in both themes and screen sizes with keyboard navigation. Run the affected gates and the full `./bin/slk check ready --output brief` under the VM build guard.

Pilot one member and one additional role. Stop on any unexpected read, write, missing assignment or change to public access. Disable new grants, revoke affected managed links, invalidate sessions and verify the original access matrix. A switch alone leaves existing Directus grants active. Retain the CLI fix and draft protections during rollback.
