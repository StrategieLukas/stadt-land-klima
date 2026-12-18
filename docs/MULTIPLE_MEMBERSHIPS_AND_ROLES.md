# One account for several local teams and editorial duties

Implementation proposal for [#157](https://github.com/StrategieLukas/stadt-land-klima/issues/157). No access changes are included in this document.

**Keep one login and one primary Directus role.** Use the existing membership list for the teams a person belongs to. Give a person additional duties through individually assigned, reviewed policies. Ship the two changes independently so that a problem with editorial access never requires undoing a team membership.

For example, Lea is a `LokalteamMitglied` in A. She accepts an invitation to B and later takes on Erfolgsprojekte editing. She signs in once. When she edits a rating, the server checks its team against her memberships. When she publishes a success story, the editorial grant authorizes that action.

| Change to Lea's account | Team work allowed                          | Success-project work allowed                        |
| ----------------------- | ------------------------------------------ | --------------------------------------------------- |
| Starting point          | A                                          | Contribute drafts under today's rules               |
| Add B                   | A and B, never C                           | Contribute to A and B separately                    |
| Grant article editing   | Same teams, same verification requirements | Edit and publish articles across teams              |
| Remove A                | B only                                     | Editorial work continues, including articles from A |
| Revoke article editing  | B only                                     | Back to contributor access for B, no publishing     |

Also test the reverse removal order. Lea's teammates inherit none of her additional permissions.

## What to reuse

- [The user field](../src/directus/schema/fields/directus_users/localteams.yaml) is already many-to-many through `junction_directus_users_localteams`. Each pair carries its own `receive_mail`. Keep this as the source for membership. Check `localteams.admin_id` for the designated administrator of a particular team. An administrator of A can be an ordinary member of B.
- [Teammitglieder](../src/directus/schema/fields/editors) holds one team's reference to a user, organisation and internal comment. Keep one linked `editors` row per ordinary member/team pair. A founder can have a membership without an editor row. Putting several teams on a single editor record as suggested in #157 would share those notes and create a second membership list to synchronize. Show the account holder their teams in Studio. Give administrators an add/remove control over those links. Keep each team's roster limited to its own assignments.
- [LokalteamMitglied](../src/directus/roles/LokalteamMitglied.yaml) already includes `Erfolgsprojekte-Contributor`. [ErfolgsprojekteRedaktion](../src/directus/roles/ErfolgsprojekteRedaktion.yaml) adds broad article and organisation rights and tour editing. [Directus combines policies additively](https://directus.com/docs/guides/auth/access-control). An additional grant can expand permissions. A team selector cannot limit them. Keep Directus at 11.17.4 and test effective access on that version.

## 1. Establish a baseline and protect shared content

Build fixtures for A, B and an unrelated C. Record successful reads, returned fields, writes and expected denials for an ordinary member, founder, editorial user, planning user and anonymous visitor. Use each account's own credentials in Directus REST and Studio. Check anonymous access separately. Preserve these single-role tests throughout.

On a protected restored copy, run a read-only preflight. Count duplicate pairs, null or dangling links, linked editors without membership, memberships without editors, missing administrator links, existing multi-team users and direct policy assignments. Preserve unlinked legacy notes from the [editor migration](../src/directus/cli/migrateEditorUsers.ts). Block ambiguous records for review. Never merge accounts by name or email, infer access from notes or reset mail preferences. Save the before/after differences privately. Before the first import, address the [risk to user grants](#3-add-success-project-editing-to-a-member).

**Two sharing rules need attention before adding either responsibility.** A new team could see earlier drafts by Lea. Even with just one team, her teammates could gain access to drafts she creates as an editor.

1. [Contributor permissions](../src/directus/policies/Erfolgsprojekte-Contributor.yaml) follow `user_created.localteams` for reading, updating and deleting articles. Add a stable team reference such as `articles.contributor_localteam`, independent of the author's later memberships and the optional map municipality. Default to the sole eligible team for ordinary contributors. With several teams, require an explicit choice validated on the server. Make the choice between a team contribution and an editorial draft explicit for mixed accounts. Keep editorial drafts separate from team and personal work. Reject attempts to change ownership through ordinary edits. Apply the same boundary to related records. Keep published reads unchanged.
2. [Team comment reads](../src/directus/policies/Lokalteam-Mitglied.yaml) also follow the author. Check the target collection and item against the reader's actual access, including question comments. Reuse the [election hook](../src/directus/extensions/election-check/src/category-access/index.ts) pattern for generic item references. Cover list, direct and nested reads. Unknown targets must not become visible through a shared author.

Introduce the nullable field and a draft type (team, personal or editorial) through YAML. Populate new writes, then compare old and proposed access before switching filters. Ensure existing wildcard permissions cannot change these fields outside the checked creation or migration path. Backfill only proven ownership. Review ambiguous drafts with their owners before enabling the affected accounts. Treat public submissions as editorial material and keep their contact details private. Preserve personal drafts separately. Limit the creator exception to personal work so former members lose access to the team's drafts, including their own. An editor who loses editorial access must also lose access to editorial drafts they authored. Explicitly review any loss of existing access. Test with two colleagues who share only A or only B with Lea.

## 2. Deliver #157 independently

### Add and remove one membership at a time

Extend [editor-manager](../src/directus/extensions/editor-manager/src). Share a transactional TypeScript service across Studio, the registration path and administrative changes. Preserve the account ID, primary role, credentials, consent, verification, other teams and unrelated grants. Start with active `LokalteamMitglied` and `LokalteamAdmin` recipients. Joining an existing team never sets its `admin_id`.

| Request                                                       | Expected result                                                                                                                                                                                                                          |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New email                                                     | Keep the [existing join and founding flows](LOCALTEAM_REGISTRATION.md), native activation, mail failure handling and optional notifications.                                                                                             |
| Public registration with an existing email                    | Keep the existing conflict response. Entering someone else's email cannot attach that account.                                                                                                                                           |
| Studio invitation for an eligible active account              | Offer a separate team invitation. Bind it to the account ID, team and inviter. Only the signed-in recipient can accept it once before expiry. Recheck both parties and team eligibility at acceptance. No password setup or new account. |
| Already linked or repeated acceptance                         | Preserve the current duplicate-create conflict. A retry of a completed operation must create no row, mail or grant.                                                                                                                      |
| Pending, suspended, archived, ambiguous or ineligible account | Leave it unchanged. Keep native resend restricted to its existing pending-invitation rules.                                                                                                                                              |
| Remove a membership                                           | Keep removal restricted to CMS administrators. Remove only the selected assignment and junction link, even for the last team. Preserve the account. Require transfer of designated ownership before removing its membership.             |

When the last team is removed, retain independent editorial duties. Test an empty membership list against the [Studio field condition](../src/directus/schema/fields/directus_users/localteams.yaml), which currently requires teams for both local roles. Make sure that editing the account cannot silently recreate a link and that no team data is visible.

- Keep the existing active-member and selected-team checks in [the Studio hook](../src/directus/extensions/editor-manager/src/editorInvitations.ts). Continue refusing caller-supplied user references. Store pending invitations in a private YAML-defined collection outside `editors` and the junction. Permit one outstanding request per pair. Require an authenticated confirmation in Studio, with no writes when a mail link opens. Expose no other teams, account details or internal comments to inviters. Show the recipient which team will see their email. Support cancellation and expiry. Send no join notice before acceptance.
- Use one normalized-email lock across [team creation](../src/directus/extensions/editor-manager/src/invitations.ts) and [role invitations](../src/directus/extensions/erfolgsprojekte-user-manager/src/shared/invitations.ts), which currently use different lock names. Serialize changes to the same user/team pair. Recheck authorization inside the transaction. For a member joining, write both rows or neither, default new mail opt-ins to false and reconcile forwarding after commit. Roll back a new invitation on mail failure. Audit changes by actor, user and team ID without logging email addresses or tokens. Cover bulk deletion and nested edits through `directus_users.localteams` so they cannot bypass these rules.
- After preflight and conflict resolution, enforce unique non-null pairs in both tables through an idempotent importer migration. Check the constraints again after a second import. Use [the existing composite index migration](../src/directus/cli/migrateOrganisationTeams.ts) as a precedent. Never delete duplicates automatically when notes or opt-ins disagree.

### Remove first-team assumptions

[Lokalteam-Wahlcheck](../src/directus/policies/Lokalteam-Wahlcheck.yaml) presets a question's `localteam` from `localteams[0]`. The checked [question fields](../src/directus/schema/fields/questions) have an election reference and no such team field. Verify the imported schema, remove the stale preset and use the selected election's team for questions and candidates. Test B first and last in the membership list. Reject mismatched or unrelated targets. Apply the same check to ratings, score publication, preview, invitations and mail preferences. If the user has only one team, retain the current defaults. Preserve the [acting-user verification and completion checks](../PROJECT_DECISIONS.md#editorial-and-publication-invariants).

## 3. Add success-project editing to a member

**Fix policy import and export before assigning any user policy.** [Role synchronization](../src/directus/cli/tasks/shared/syncRolePolicies.ts) selects public attachments by null role alone. [Role export](../src/directus/cli/tasks/export/exportRoles.ts) reads only role and policy. A direct user grant also has a null role. The current code could remove it on import or include it in a public export. This risk comes from source review. Reproduce it on isolated fixtures before drawing conclusions about any deployment.

- Request and validate both `role` and `user` in the [access response schema](../src/directus/cli/tasks/shared/models.ts). Public rows have both fields explicitly null. Named role rows have the exact role and a null user. Exclude all user rows from role synchronization and export. Abort on missing or inconsistent fields before writing.
- Seed a user-only grant alongside role and public attachments in an isolated database. Export to a temporary directory, import the maintained YAML twice and restart. Require identical user grants, unchanged public permissions and denied anonymous access to drafts. Assert that the temporary public export contains only public policies. Keep [startup checks](../src/directus/cli/security/startupChecks.ts) strict. Never edit public-role YAML or add a blanket exception for direct assignments.

**Start with one approved combination.** Let a CMS administrator grant an active `LokalteamMitglied` a new article editing policy without changing `directus_users.role`. Allow creating, reading, editing and publishing success stories across teams. List necessary fields and relations explicitly. The [full editorial policy](../src/directus/policies/Erfolgsprojekte-Redaktion.yaml) also permits deletion, organisation management and wildcard fields including submitter email. The pilot adds no deletion rights, organisation management, submitter contact access or tour management. Confirm that scope with the editorial team before rollout. Existing full editors retain their role unchanged.

1. Add a separate grant/revoke action to the admin module in [erfolgsprojekte-user-manager](../src/directus/extensions/erfolgsprojekte-user-manager/src). Show the exact permissions to be added. Keep both existing invitation interfaces and their conflict responses unchanged. Planning staff can still invite editors. They cannot use an invitation to elevate an active account.
2. Resolve a fixed duty key to a reviewed YAML policy by unique name on the server. Check its effective actions, fields and filters against the approved scope before enabling it. Reject arbitrary policy IDs, self-grants, unapproved combinations, service identities and direct or inherited administrator access. Use Directus services in a transaction to attach the policy to that user only. Record the created `directus_access` link ID, actor, recipient, time and outcome privately. Make repeated grants idempotent. Revoke only a matching managed link. Preserve inherited, unrelated and pre-existing grants. Recheck eligibility on role or status changes and prevent stale grants from returning on reactivation.
3. Enforce access on the server with personal credentials. Refresh permissions and verify revocation in already open Studio and website sessions. Invalidate affected sessions if needed. Preserve terms enforcement and [session boundaries](../PROJECT_DECISIONS.md#sessions-and-credentials). Review the [dashboard](../src/directus/dashboards/Allgemein.yaml), which counts primary roles. Label that count accurately or count distinct effective editors without exposing policy records.

### Extend to other duties

For each later combination, document the allowed primary roles, policy bundle, who may grant it and what remains after revocation. Include a shared policy only once and remove it only when its last managed use ends.

For an existing editorial account joining a local team, first address the primary-role checks in the invitation hook, roster email policy and Studio field conditions. Replace those role checks with verified membership and the specific action allowed for that team. Assigning team policies directly to users would currently fail the startup checks for sensitive collections. Require a separately reviewed, narrowly validated mapping before enabling this direction. Likewise review [tour editing](../src/directus/policies/SuccessProjectTour-Editor.yaml) separately because it includes `directus_roles` reads and Blökkli publication. Leave arbitrary role stacking disabled.

## 4. Regression and rollout gates

Extend the [existing test flows](../FEATURES.md#test-references) before enabling the relevant feature. Run the combined cases before granting both responsibilities together.

| Tests                                                                                                                                                | Required evidence                                                                                                                                                                                                      |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REG, USR, [role invitations](../bin/test_suite/src/roleInvitations.test.ts)                                                                          | Preserve single-team assertions. Race two invitations, registration and acceptance. Test wrong recipient, replay, revoked inviter, failed mail, concurrent removal, founder protection and last-link deletion.         |
| RAT, [mail sync](../bin/test_suite/src/localteamMailSync.test.ts)                                                                                    | Work in B with A listed first. Deny C by ID and nested write. Keep verification and publication gates. Opt into B only, remove B and check A's recipients and preferences remain intact.                               |
| EPI, EPA, [tour flow](../bin/test_suite/src/flows/tourSeriesFlow.ts)                                                                                 | Run Lea's table in both removal orders. Check persisted results, private fields, peer access to old and new drafts and comments, ordinary contributor publishing denial and unchanged full editorial access.           |
| [Startup tests](../src/directus/cli/tasks/startupChecks.test.ts), import and [session integration](../bin/test_suite/src/flows/editorSessionFlow.ts) | Compare fresh and restored databases after repeated imports. Reject unexpected sensitive grants. Retry writes with an old session after revocation. Verify anonymous, public website and service access are unchanged. |

### Suggested release order

1. Land baseline tests, the read-only inventory and the role import/export fix. Prove a second import changes no assignments.
2. Introduce draft ownership and comment checks. Compare visibility and resolve every unexplained difference before enabling new combinations.
3. Ship the membership service and election fixes. Pilot A and B without editorial rights.
4. Ship article grants. Pilot a single-team member, then run the combined scenario. Steps 3 and 4 can switch order after the shared safeguards pass.

Use separate switches for accepting additional memberships and granting duties. Keep revocation available with both switches off. Rehearse on restored staging data with isolated mail. Stop on any unexpected permission, missing link, changed recipient or stale-session write. Compare actual access against the baseline after each step.

For each implementation change, apply [YAML](../src/directus) via `./bin/slk cms import --env development`. Use the [central rate limits](../src/frontend/server/utils/rateLimitConfig.ts) for new operations, provide DE/EN/IT copy and check Studio in both themes, narrow and desktop layouts and keyboard navigation. Update [the role decisions](../PROJECT_DECISIONS.md#cms-configuration-and-roles), registration guide and feature inventory with exact coverage. Run affected gates and the full `./bin/slk check ready --output brief` under the VM build guard.

### Rollback

Freeze new assignments and pending acceptances. Disabling a switch leaves existing database permissions in force. Use the audited operations to undo only the affected additions, invalidate cached access, reconcile mail and repeat the denial tests. Preserve content, accounts, notes and unrelated later changes. Keep the importer fix and stable content ownership in place while any such records exist. Never roll back to author-based sharing while multi-team or mixed-duty users remain.
