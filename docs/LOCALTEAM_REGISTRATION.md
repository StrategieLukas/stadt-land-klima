# Localteam registration

The canonical public entry point is `/register_localteam`. Links from municipality pages, nearby municipalities and unfinished rating popups on both maps can preselect an area by its official regional code (ARS). Join buttons use `?mode=join`. If a municipality has no valid code, its name prefills the search so visitors can select the right area. The join form opens automatically only after the server confirms the selected municipality has a team. Visitors can also search for an eligible municipality or change the selection. The registration page checks Directus for a linked localteam before showing an action. A failed lookup offers a retry.

| Selected municipality           | Action                  | Result                                                                                                                                                                                                                                                                   |
| ------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| An existing localteam is linked | **Lokalteam beitreten** | Creates an invited, unverified `LokalteamMitglied`, links it to the team, and adds a Teammitglieder (`editors`) record. The Directus invitation email opens the native account activation and password selection screen.                                                 |
| No localteam is linked          | **Lokalteam gründen**   | Creates an active, unverified `LokalteamMitglied` and assigns the account as the new draft team's admin and member. It creates a draft municipality and initializes the normal preview and assessment configuration. The welcome email contains the password setup link. |

Both actions ask for a first name, last name and email address. An optional phone number uses international format, for example `+4915112345678`. The user account holds these details. The Teammitglieder record holds the account and localteam references, the organisation and the internal comment, along with system metadata. Directus Studio uses a temporary invitation email input and resolves the displayed name and email from the referenced user. An active, verified viewer with the local membership policy sees those details for all active teammates, including the administrator. The teammate may be unverified. Pending and suspended accounts stay hidden.

## Invitations in Studio

The designated administrator must be an active, verified member of that team with the membership and invitation policies. Founders start unverified. An SLK administrator must verify them before they can invite colleagues. An editorial account with personal policies follows the same rule. The sender can invite up to 10 people in any seven days. A full-site administrator has a separate limit of 20 in any 24 hours and must still satisfy the local invitation rules. Website visitors can still join through the public registration form under its own limits.

## Email

- A successful join or founding sends a signup notice to `info@stadt-land-klima.de`.
- Joining shows a checked checkbox. With the checkbox selected, active members of the selected team receive a private email with the joiner's first name and email address. Other recipient addresses are hidden. The notice goes out after signup, while the joiner's account is still invited. Clearing the checkbox suppresses this notice.
- The invite is sent through the same code as a Directus Studio invitation. A failure to send the invite rolls back that join. A failure in a post-commit notification is logged without cancelling signup. Welcome-mail failure on the founding path leaves the account available for Directus password recovery. A successful send indicates transport acceptance. Inbox delivery depends on the mail service.

## Server and schema

Each user can have one local team or none. Each team can have many members. A designated administrator can only hold membership in the team they administer. The [migration and recovery procedure](MULTIPLE_ROLES.md#rollout-and-recovery) preserves existing links and stops on conflicting assignments or mail preferences.

`GET /api/register-check` returns the team-existence flag and current rating summary without user identifiers. `POST /api/register-municipality` validates the request, checks both abuse challenges and limits writes to five requests per minute per IP. It calls the administrator-only `POST /localteam-registration` Directus endpoint. The browser never supplies a team or role ID. The server selects the team from the ARS, checks a trusted name for older municipality records without ARS, and rechecks the requested action before writing. A stale selection asks the visitor to refresh the choice. An existing account is left as-is. Creation uses an ARS lock and a database transaction so competing submissions cannot both found a team for the same municipality.

Build the Directus application image and run `./bin/slk cms import --env development` when validating the feature locally. The importer adds the replacement field before the data backfill. Legacy editor rows link to an unambiguous account with the same team membership. Unmatched records keep their organisation and comment with an empty user reference. The migration removes the old copy from editor revisions. The schema import removes the old email column and deactivates the former editor flows. Development sends mail to its local logging transport.

## Regression coverage

- **REG** exercises the municipality selector, both signup actions, roles, membership records, optional phone and notification consent, stale selection, duplicate email, simultaneous founding. It also checks preview URLs and rating states.
- **USR** exercises the Directus Studio invitation screen, the shared invitation path, the user relation, rejection of duplicate and cross-team assignments, and the team permission boundary.
- **P6** checks input, CAPTCHA and rate-limit failures, conflict responses and signup mail status. Run with the readiness profile. SMTP message inspection runs when the development test suite has a `TEST_MAILPIT_URL` capture endpoint.
