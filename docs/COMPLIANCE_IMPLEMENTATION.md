# Compliance implementation and release handover

This document records the repository implementation against the
[original assessment](COMPLIANCE_CHECKLIST.md). It distinguishes controls in
source from the operational and legal decisions required to use them.
The [operations runbook](COMPLIANCE_OPERATIONS.md) supplies procedures,
worklists and evidence expectations for those decisions.

| Requirement    | Repository control                                                                                                                                                                                                                                                                                   | Remaining work                                                                                                                                                                                            |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-01         | Studio requires separate terms acceptance and privacy acknowledgement before workspace access. Each receipt records the displayed version and SHA-256. The server verifies all outstanding documents in one transaction.                                                                             | Approve the actual agreement and privacy text, verify one current version per type, review historic evidence and audit each elevated custom contribution operation.                                       |
| REQ-02–03      | A restricted rights register stores content/version, status, licence, rights holder, attribution, source, modifications, permission evidence and permitted uses. Project submissions record the version and time of the existing photo-rights declaration.                                           | Inventory existing works, resolve permissions with holders and review each public DTO/export’s licence treatment. The private register does not clear a work for publication by itself.                   |
| REQ-04         | Native CMS revisions remain. Agreement evidence, case decisions and election dispatch input snapshots provide dedicated records.                                                                                                                                                                     | Decide retention and review the provenance of any remaining elevated database operations and historic assessments.                                                                                        |
| REQ-05–06      | Existing scoped DTOs and personal tokens remain. The spare Frontend-Public identity can read only files in the public folder. Protected report and privacy cases are excluded from broad editorial policies.                                                                                         | Review real deployed assignments, inherited policies, static/preview credentials and the scope of elevated submission credentials.                                                                        |
| REQ-07         | Removing an editor record removes the team relationship without deleting the account. The runbook separates team access, offboarding and compromised credentials.                                                                                                                                    | Exercise complete suspension including an already issued CMS token, the active website session, candidate links and any preview in scope.                                                                 |
| REQ-08         | Website login supports Directus TOTP. The new Compliance-Reviewer role requires TOTP.                                                                                                                                                                                                                | Enrol and verify existing privileged users and recovery contacts before rolling mandatory MFA out to those roles.                                                                                         |
| REQ-09–10      | Directus strips metadata on JPEG, PNG and WebP upload and import. It retains full resolution through 5 MB and only the reduced image above 5 MB. Pages request optimized sizes. Existing limits apply. Folderless images go to `public`, even for drafts. Explicit folders stay intact.              | Verify existing files and restore/import paths, review legacy metadata and copies, and set operational policy for PDF, SVG, animation, office files, archives, storage budgets and scanning.              |
| REQ-11–12      | Existing assessment dates, source fields, catalogue and revision controls remain. The runbook describes linking corrections to a specific catalogue, record and revision.                                                                                                                            | Complete provenance display and correction linkage consistently across content types. Define what specific review labels attest to.                                                                       |
| REQ-13         | Public illegal-content intake accepts precise location, explanation, good-faith declaration and the statutory contact exception. It creates a private case reference, offers contact by email and acknowledges reports with a contact address.                                                       | Staff the mailbox, rehearse email-only intake and test actual acknowledgements with approved recipients across required languages.                                                                        |
| REQ-14–15      | The restricted case workflow stores scope, basis, automation and redress. Closure requires those fields. Directus retains existing history. The runbook separates reporter and contributor messages and documents reversible restriction checks.                                                     | Assign case handlers and approvers, perform real manual notifications and verify withdrawal and restoration across caches, search and exported materials.                                                 |
| REQ-16–18      | The operations runbook provides escalation, evidence handling, decision records and a per-service applicability assessment.                                                                                                                                                                          | Confirm and publish staffed contact points. The association and counsel must determine applicable classifications, exemptions, emergency and authority-order channels, appeals and reporting obligations. |
| REQ-19–21      | Election approval captures immutable dispatch settings, published questions and candidate addresses. The sender checks approval, reserves bounded delivery quotas, prevents duplicate candidate/type sends and records accepted or uncertain outcomes. Test messages contain no live candidate link. | Verify historical approvals and reapprove active dispatches. Review provider delivery references, incomplete sends, DNS, access, evidence retention and incident handling.                                |
| REQ-22         | Public results document scoring, weighting and handling of missing responses. Approved dispatch snapshots preserve the source question set.                                                                                                                                                          | Record election-specific thesis selection, sources and historical methodology versions. Approve neutrality and publication procedures.                                                                    |
| REQ-23         | Ordinary result URLs carry no answer profile. Copy explicitly creates a fragment link, while link-only social actions share the general election URL. Analytics discards profiles. Legacy query links are scrubbed after reading.                                                                    | Review existing retained query logs and any already shared links. Complete the Article 6/9 analysis for candidate data.                                                                                   |
| REQ-24, REQ-28 | The runbook starts a processing and provider inventory. Collection-specific privacy links, analytics URL filtering and lazy third-party activation reduce disclosure. The CMS checks live Listmonk status, separates optional double opt-in from terms acceptance and verifies withdrawals.          | Approve purpose, legal basis, recipients, transfers, retention and deletion for the actual deployed services. Update the published notices.                                                               |
| REQ-25         | Public data-rights intake uses restricted cases. The read-only footprint script gathers checked CMS fields to a private review export. The runbook covers verification, other providers, legal holds, deletion and restore reconciliation.                                                           | Verify identity and secondary data stores for each request. Approve and execute individual deletion decisions, and maintain the minimal deletion ledger.                                                  |
| REQ-26         | The incident and breach-response runbook defines awareness, containment, risk assessment, decision records and notifications.                                                                                                                                                                        | Appoint a lead and deputy, confirm supervisory channels and rehearse the process.                                                                                                                         |
| REQ-27         | The recovery runbook incorporates existing encrypted backups and tests for reapplying erasures.                                                                                                                                                                                                      | Run isolated restoration exercises, record RTO/RPO, and set approved time-based retention across actual scopes.                                                                                           |
| REQ-29–33      | Owner, deputy, provider, DPIA and recurring review worklists are documented. Existing security audits remain.                                                                                                                                                                                        | Assign people and deadlines, resolve contracts, screen risks and record periodic results.                                                                                                                 |

The same review also covers DDG/MStV notices, TDDDG, Listmonk withdrawal,
candidate outreach, political advertising, accessibility, DPO applicability and
AI-assisted publication. The current public legal notice and privacy page are CMS
pages. The existing privacy page needs editorial and legal review against the
new reporting features, automatic Plausible analytics and the deployed provider inventory.

## Operator use

Import the normal Directus configuration before starting the updated application.
Before opening intake, verify permissions with the actual role assignments and
ensure the current terms and privacy notice are populated. Review existing public
images, including those linked from drafts, for any unintended disclosures.
Manually reapprove active elections after verifying the recipients and messages.
Check previously hidden elections for missing publication history before rollout.
After first publication, only one-time thank-you messages to respondents are
permitted. A batch interrupted by publication records unsent reservations as
`blocked`. Check the delivery records since internal reports also stop.

Before enabling the consent hook, have the responsible operator approve and
publish exactly one current terms version and one current privacy notice.
Verify the module and endpoint first. Enable the hook last and check the
result inside Directus with this read-only command.

```bash
/directus/cli/node_modules/.bin/tsx /directus/cli/security/startupChecks.ts --consent-readiness
```

Test password setup and invitation links with fresh accounts, then try a
collection URL and read and write requests before and after confirmation.
Verify a returning user who needs only the new privacy notice. A disabled
bundle or no current documents leaves the workspace accessible. Each current
document is enforced independently when all three components are enabled. The account limit is
five acceptance attempts per minute, including retries with stale versions.

For an authorised data-rights case, create a mode-0600 JSON input with
`caseReference` and an already verified `userId`, `email`, or both. Run inside the
Directus container with the private CLI credential and the loopback CMS origin:

```bash
node /directus/cli/tasks/privacyFootprint.ts /private/request.json /private/review.json
```

When both identifiers are supplied the current address must match the account.
Address matching ignores case and rejects ambiguous accounts. Verify historical
addresses separately and run a separate email-only lookup for each one.
The output is a private review artifact. Review it against the full provider and
record checklist, and restrict and dispose of it under the case policy.

## Acceptance scope

Use the full readiness run, the isolated CMS fixture checks, protected content
responses and browser interactions to verify the implementation. A signed legal
classification, documented training, approved retention and permissions, provider
contracts, and production delivery are separate acceptance evidence.

The Linux readiness suite passed on the isolated development stack.
Separate local checks verified concurrent exact-version acceptance, stale-version
rejection and immutable released terms, a real Directus TOTP challenge and opaque
website session, anonymous notice intake and reasoned closure, rejection of
malformed raster uploads, automatic publication at the original asset URL,
restricted folder access and rejection of an election dispatch after a recipient
changed. The notice form was exercised for keyboard
focus, the contact exception and the email alternative in light desktop and dark
mobile layouts. The footprint script wrote a mode-0600 result for a synthetic
case. Real mail delivery and deployed acceptance remain operator checks.
