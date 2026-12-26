# Compliance operations

This runbook implements the operational work described in the
[compliance checklist](COMPLIANCE_CHECKLIST.md). It covers decision records and
handoffs. Record names, schedules, contracts and decisions in the association’s
restricted working records. Keep real cases, contact details, licence evidence,
secrets and incident records out of Git.

## Assign ownership before release

The board records a primary, deputy, monitored contact and review date for each
area. Check permissions and escalation coverage when someone joins or leaves.

| Responsibility                          | Cover to record                                              | First exercise                                                                                          |
| --------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| Illegal-content notices and corrections | Reviewer, deputy, legal escalation and publishing operator   | Report a test item, close the case with reasons, restore a restricted test item                         |
| Authority requests and imminent harm    | Legal contact, deputy, incident lead and after-hours channel | Authenticate a test order and record its applicable deadline                                            |
| Data rights and regulator communication | Privacy lead, deputy and authorised data export operator     | Find and review test data for a contributor and an unauthenticated submitter                            |
| Security and restoration                | Incident lead, containment and backup operators, deputy      | Restore a backup in isolation and rehearse breach assessment                                            |
| Election dispatch                       | Central approver, sending team and mail operator             | Approve a fixture, change one input, verify rejection, then verify delivery to an approved test address |
| Rights and attribution                  | Editorial rights reviewer and deputy                         | Inspect a published item, its evidence and its export treatment                                         |

Assign `Compliance-Reviewer` only to people who handle the protected cases or
rights register. This role requires Directus TOTP. Enrol and verify TOTP before
assigning it, record a recovery contact, and test the website login if the role
uses it. For existing privileged roles, inventory MFA enrolment first and require
TOTP in the human policies once people have completed enrolment and a recovery
exercise. Use existing scoped service identities for automation.

For removal from a team, confirm the editor record and remove that membership.
The editor-deletion operation preserves the user and their other memberships.
For full offboarding or compromise, first suspend the account in Directus,
invalidate CMS sessions, clear static tokens and revoke application sessions.
Replace candidate and preview credentials only when those credentials are in
scope. Test an already-issued CMS token and website session. Record who acted,
when, the reason, affected credentials and how access was verified. Preserve
shared contributions and any applicable hold while handling account data.

## Public notices, corrections and authority requests

The footer links to a structured notice in the existing
[`/contact` form](../src/frontend/pages/contact/index.vue). It accepts a content
URL, a reason, a good-faith declaration, and the specified exception for reports
concerning offences under Articles 3–7 of Directive 2011/93/EU. It returns an
opaque case reference and provides the public legal address as a human alternative
to CAPTCHA. The email notification to staff contains the case reference.
The acknowledgement to a person who supplied an email address contains the
reference and carries no evidence. An absent field or an email submission is
not a reason to disregard an otherwise actionable report.

1. Check the restricted intake in Directus and the legal mailbox. Create or link
   a case for reports received outside the form. Keep a single timeline with
   receipt, the content record and revision, the reporter’s explanation, decision,
   notification attempts and any review. Limit evidence to what is needed.
2. Determine which service and rule apply. For corrections, identify the affected
   public assessment and catalogue version. Consult the responsible localteam or
   municipality where appropriate and keep the original and corrected versions in
   native revision history.
3. For possible imminent harm or an authority order, contact the designated lead
   immediately. Verify the sender and applicable jurisdiction and authenticate
   orders independently. Record the date, legal basis, scope, requested action and
   deadline. Apply the specific procedure for Article 18, a competent authority
   order, terrorist-content orders, or a personal-data breach. These have
   different tests and deadlines. Do not copy or forward suspected child sexual
   abuse material.
4. Choose the narrowest effective action and record the reason, basis, scope,
   duration and whether automated means contributed. Use existing CMS
   unpublication or withdrawal controls and record the old state and revision.
   Move an independently released asset out of the public folder if the decision
   covers the asset. Review redirects, translations, generated social images,
   transforms, exports and downstream caches separately.
5. Verify the actual URL and public API anonymously, then search results, media
   originals and variants, old URLs, previews and exports applicable to the item.
   Invalidate caches and remove obsolete search records if a surface lags. A CMS
   status by itself is insufficient evidence of withdrawal. Restoration is a
   separate documented decision followed by the same surface checks.
6. Close the case only when the decision and review information have been
   recorded. Send a short outcome with the case reference to the reporter if
   contact was supplied. Send the affected contributor a separate statement of
   reasons where applicable. Include the action, facts, rule or legal basis,
   territorial scope and duration, automation, and the applicable review or
   redress options. Exclude reporter identity and restricted evidence unless an
   authorised disclosure decision specifically applies. Record delivery and
   failures. Allocate internal review to a different person where feasible.

The [live legal notice](https://www.stadt-land-klima.de/impressum) lists the
association and legal email. Confirm authority and user points of contact,
supported languages, receipt, human response, backups and absence coverage before
describing them as staffed routes. Keep authenticated orders and sensitive
evidence in restricted records rather than ordinary email attachments.

For transparency reporting, maintain counts by notice category and source, rule
basis, action, automation, reviewer outcome and handling time. Record which
articles apply and why before publishing an aggregate. Never publish case
details or infer that the small-enterprise exemption replaces hosting duties.
[Digital Services Act](https://eur-lex.europa.eu/eli/reg/2022/2065/oj/eng)

## Data rights and consent

Use the privacy-request type in the contact form or accept requests through the
published privacy contact. Acknowledge and record the arrival date, scope, safe
reply channel and deadline. GDPR requests generally require a response within
one month. Use proportionate identity verification when there are reasonable
doubts. Ask only for information needed to match the request and do not request
passwords or routine copies of identity documents. Record any lawful extension
and communicate it within the applicable initial period.

For each verified request, copy the following worklist into the restricted case:

| Search area                 | Lookup keys and review                                                                                               |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Directus account and teams  | Account UUID, previous relevant email, memberships, invitations, linked localteam and access credentials             |
| Editorial material          | Author and contributor UUIDs, associated ratings, articles, uploads, rights records and relevant revision references |
| Anonymous forms and reports | Known contact, case reference, relevant date range and public content location                                       |
| Elections                   | Candidate UUID and election, correspondence, response publication, access credentials and dispatch evidence          |
| Other services              | Provider-local IDs in Listmonk, mail, media, monitoring, translations and search                                     |
| Backups                     | Affected records and deletion instructions to reapply before restoring access                                        |

Use filtered private exports of the affected records and preserve provenance.
For bugs and suggestions, open the matching feedback record with a feedback
reviewer to check for a screenshot. The routine email and privacy inventory
omit the image itself. Sanitised database exports also clear screenshots. Treat it as part of the feedback when reviewing access,
retention and erasure, including any revision history. Check for other people’s
details before sharing it.

Review the export for unrelated people’s data, security secrets and privileged
evidence before transfer. Respond through a verified channel. Distinguish access,
portability where applicable, rectification, restriction, objection, erasure and
withdrawal from account closure. For erasure, note exceptions, ordinary retention,
any legal hold and actions per storage system. Update source data, then search,
translations, processors and copies as applicable. Maintain a minimal deletion
ledger with record references and status. Reapply the ledger to any restore
before reopening it. Verify the outcome with a second reviewer.

A founder sets a password through the welcome link. An invited member follows
the invitation. The first authenticated Studio session and any later session
missing a current receipt open the same review page. Users must accept the terms
and acknowledge the privacy notice individually. They can sign out at any time.
The website editor links to Studio for this step. The public website and API
service identities remain available.

Publish one nonempty version per type after approval. Archive the previous
version before activating its replacement during the maintenance window. A gap
with no current version removes that requirement. Multiple current versions
of one type or an empty current text block access until corrected. Run the
[readiness check](COMPLIANCE_IMPLEMENTATION.md) before reopening Studio.
Interactive administrators also need receipts. Retain the administrative
automation credential for import and configuration recovery.

The application records each confirmation with account, version, language,
SHA-256 and server time. Historic receipts for a current version still count,
including records with an unknown hash. Review the evidence before reusing a
version. To collect fresh acknowledgement, issue a new version. Review notice
obligations separately when documents change. A privacy acknowledgement
confers no newsletter consent or distribution rights.

### Newsletter management

Directus serializes newsletter actions per account through provider verification.
A cancellation waits for a preceding resend to finish. Provider failures still
consume the request quota and emit a sanitized failure event. Verify provider
state after an ambiguous timeout before retrying.

Listmonk owns subscription and withdrawal for the configured list. The CMS
agreements module checks the signed-in account's current address after
workspace access is granted. The mandatory page never contacts Listmonk.
Only an explicit subscription request starts confirmation. Existing accounts can subscribe, resend a pending
confirmation, refresh after following the email link, cancel or unsubscribe.
The older opt-out route also checks delivery state before clearing local history.
An address change does not transfer a subscription. Use the unsubscribe link
for the previous mailbox. Never enrol users from historic records.

Verify [configuration and permissions](../README.md#directus-newsletter-management)
before rollout. The panel respects suppressed accounts and avoids requesting
a confirmation that could also confirm other pending double opt-ins. Resolve
those with the subscriber in Listmonk. A successful request verifies provider
state only. Check mail delivery and bounce logs separately. If a request fails,
[inspect the error](CENTRAL_LOGGING.md#newsletter-synchronisation) and refresh
provider state before retrying. Do not retry sends automatically.

[GDPR](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng)

## Breach and recovery procedures

1. Open a restricted incident record. Capture when the incident was detected and
   when the controller became aware, affected systems, categories and approximate
   scale, containment and evidence custody. Preserve minimal evidence. Involve the
   incident and privacy leads and document who makes the notification decision.
2. Determine confidentiality, availability and integrity impacts. Assess likelihood
   and severity of harm and whether the breach is unlikely to create risk. Record
   the reason for the decision and any later reassessment.
3. Where notification is required, submit to the competent supervisory authority
   without undue delay and, where feasible, within 72 hours of awareness. Include
   the nature, affected categories and approximate counts, contact, likely
   consequences, mitigations and any reason for delay. Supplement an initial
   report as necessary. Where high risk requires notifying affected individuals,
   use clear language without undue delay.
4. Contain and recover. Revoke compromised credentials and isolate affected
   material. Use verified backups, restore database and uploads, restore approved
   configuration and secrets, and reset risky sessions before reconnecting.
   Reapply erasure/restriction records and reconcile providers before reopening.
5. Close after mitigation, follow-up, review and a dated prevention plan.

Run restoration exercises in an isolated environment with outgoing SMTP and
production integrations disabled, restricted access and encrypted storage.
Use the [deployment checklist](../DEPLOYMENT_CHECKLIST.md) and its backup commands.
Record snapshot age, recovery time, data checks, test owner and corrective actions.
Set and approve time-based deletion and recovery objectives for every backup
scope, in addition to the existing count-based safeguards. Monitor missed nightly
jobs and expiry. Deployed verification is a release record separate from CI.

[EDPB breach guidance](https://www.edpb.europa.eu/system/files/documents/2025-03/edpb_summary_092022-012021_data_breach_en.pdf)

## Rights, provenance and elections

Record rights evidence per content version in `content_rights`. Link the actual
source and revision; record licence version, rights holder, attribution,
modifications, permitted uses and restricted evidence. Mark it unresolved until
checked. Separate the ability to display the item from the right to redistribute
it under a site or dataset licence. Keep documented valid existing permissions.
Replace, restrict or withdraw material whose intended use cannot be justified.
Check personal-data and personality rights independently. Keep rights-holder
identities or permission documents private when they are not required for
attribution.

Directus puts images uploaded without a folder in `public` immediately. An
asset link can work while its page is still a draft. Choose a restricted
folder at upload time for any image that must stay private. Moving a page
back to draft does not withdraw its images.

Keep a separate copy before uploading if you need the original for print or
editing. Directus strips embedded metadata from new JPEG, PNG and WebP files.
It preserves the resolution through 5 MB (5,000,000 incoming bytes). Above
that threshold it saves only the reduced image, up to 2,560 pixels on its
longest side and 5 MB. This also applies to replacements and URL imports.
Web pages request smaller versions as needed. Retain the `__slk_web` files
with their corresponding uploads when restoring a backup. They allow web
display of full-resolution images larger than the transformer's input limit.

When publishing a localteam assessment, record the contributor or organisation,
assessment date, catalogue and methodology version, sources and review scope.
Distinguish source checks from independent verification. Record the revision,
actor and reason for significant changes. Prefer existing Directus revisions for
the item; use a linked case or publication record for elevated actions or
corrections where the native revision is incomplete.

For Wahlcheck, preserve the date, approved questions, publication rules, candidate
responses, scoring/weighting rules and sources used for each election. Use a new
methodology identifier whenever calculation changes affect historical results.
The public explanation describes the current distance formula and handling of
missing answers. Define an editorial review of neutrality and sponsored content
before publication.

On election approval, the CMS records the dispatch inputs. Before sending, review
the data, published theses, rendered copy, logo and recipient scope. Reapprove
after a relevant change. Test messages use a preview link and the controlled test
mailbox. The sender caps actual deliveries per election, actor, address and the
whole CMS in a rolling day. Each candidate or party receives an individual
message. Before first publication, a live batch sends one report to `wahlcheck@stadt-land-klima.de`
with the parties or candidates attempted and their initial transport outcomes.
The report omits recipient addresses and access links. Preview emails and runs
with no new delivery attempts generate no report.

Before reserving deliveries, the CMS checks all nonblank addresses in the election.
It ignores surrounding whitespace and case. A duplicate stops the entire batch,
including reminders and thank-yous, and blocks previews. Studio lists each shared
address and the affected names and record IDs. Correct the addresses, save the
records and obtain fresh approval before retrying. Distinct plus aliases remain
distinct addresses. Never use aliases to work around a shared address in a real
election.

Reservations and missing access tokens commit together. A failed token write
rolls back before any transport attempt and allows a retry. A batch interrupted
before handoff leaves the unsent recipients marked `blocked`. After reviewing the
current approval and eligibility, start the batch again. The ledger excludes
accepted, uncertain and outstanding reservations. The 150-recipient
daily limits remain in force. A mixed result stays open. Check failed and
skipped recipients before retrying. An earlier reservation counts toward
completion only with an accepted handoff to the current address. Never
clear a reservation to force another attempt.

Before publication, an approved reminder run checks each nonrespondent’s
current address against confirmed invitation handoffs. A partial batch can
therefore reach the confirmed subset. The summary distinguishes an address
change from a missing confirmation. Review both before retrying.

If all invitations were accepted and the completion flag is missing, verify
the delivery records and repeat the invitation action. When every current
recipient has a matching confirmation, the service rechecks approval and the
current recipient list under lock, repairs the status and logs
`directus.election.invitations_reconciled` without another handoff.
A retry with outstanding, never-attempted recipients can send them.

If publication interrupts invitations, leave the
batch incomplete. Every live thank-you requires a respondent with an
accepted invitation to the current address, even for an election marked
as fully invited. Historical elections without individual delivery records
cannot establish that eligibility. Do not invent delivery records. The summary distinguishes respondents without
a confirmed invitation from those whose current address differs. A fully skipped
run leaves the thank-you action available. Do not mark the invitation batch
complete to enable it.
After publication even a thank-you batch sends no internal report.

Monitor the sending mailbox and the mail provider for later mailer-daemon
rejections and other bounces, including for entries the report marks accepted.
If the report itself fails, check `directus.election.mail_report_failed` in the
CMS logs and consult the recorded delivery entries. Review reserved or uncertain
entries through a designated mail operator before any retry. Use
`ELECTION_MAIL_DISABLED=true` to suspend new review requests, tests, invitations,
reminders and thank-you batches. Restart Directus after changing the setting.
Both the boolean and string values work. Unrecognised values stop dispatch.
Allow for an already active batch when managing an incident. Each live handoff
rechecks approval, address, access token and response eligibility under lock.
Check the recorded outcomes for skipped or uncertain deliveries.

During simulation the restricted mailbox receives original messages, including
blind recipients and attachments. Use synthetic recipients and data, limit
mailbox access to authorised testers and delete test mail after verification.
Use the runtime audit to check the effective mode without sending. Simulated
newsletter confirmation contains no working link and requires no provider
credentials for the default signup. Use an isolated provider to test the real
double opt-in and withdrawal workflow.

Verify SPF, DKIM, DMARC,
bounce handling and real delivery before enabling production dispatch.

## Processing, providers and recurring review

Use the following as the initial processing inventory. Confirm the controller,
legal basis, exact recipients, international transfers, retention and deletion
for each row before approving the register.

| Processing                              | Purpose and subject/data categories                                                                 | Controls to verify                                                                                                           |
| --------------------------------------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Account, registration and contributions | Contact and authentication data, localteam relationship, content, timestamps and editor history     | Scoped identities, TOTP, permissions, session revocation, retention for active and closed accounts                           |
| Publications, files and search          | Contributor/author credits, source and file metadata, published ratings, articles, feeds and search | Automatic image publication, restricted folders, attributable licences, unpublish and index/cache verification               |
| Public forms, feedback and cases        | Contact details, message, optional screenshot, related content, security proof and a case timeline  | Purpose limits, restricted case recipients and retention, proportionate protection                                           |
| Elections and Wahlcheck                 | Candidate data and contact, approved mail inputs, public answers and browser-local visitor answers  | Article 6/9 and Article 14 review, secret-link handling, no profile analytics, limited correspondence and evidence retention |
| Delivery and newsletter                 | SMTP, provider delivery data, Listmonk confirmation and unsubscribe state                           | Separate transactional and marketing purposes, suppression, list ownership and sender checks                                 |
| Hosting and runtime                     | Logs, Redis, CMS history, uploads, backups, audit and monitoring                                    | Access and retention, trusted traffic sources, test restore, deletion ledger, redacted reports                               |
| Website preferences and embeds          | Locale, theme, essential session data, automatic Plausible analytics and externally activated media | Lifetimes, TDDDG assessment, analytics URL and referrer exclusions, deferred third-party requests                            |
| Integrations and AI-assisted work       | Hosting, mail, encrypted backups, analytics, Listmonk, Cal.com, YouTube/Vimeo, DeepL and Mistral    | Contracts, locations/subprocessors, support access, transfers, approved input and human publication review                   |

For each provider record role, data, legal/contract basis, subprocessors, location,
support access, deletion, incident notice and reviewer. Review SLK and LocalZero
responsibilities based on actual decisions and contracts. Record DPO applicability
under Article 37 GDPR and § 38 BDSG, and keep a privacy lead regardless of the
outcome. Screen candidate political data, monitoring, AI and cross-service
tracking for DPIA requirements. Determine the DSA classification, service by
service, and any enterprise-size exemption using the actual organisation and
linked entities. Assess BFSG, applicable accessibility commitments and political
advertising based on actual service and campaign activity.

Review permissions, mail abuse, incident drills, deletion samples, restore
exercises and licence samples on an approved recurring schedule. Test keyboard
navigation, screen readers and document alternatives in the essential journeys.
For AI-assisted work, define allowed inputs, prohibit confidential case material
in unapproved providers, and record human review and any required AI attribution.
Retain existing dependency and image audits and the Directus version boundary.

Update the published privacy notice and other notices with the approved
collection-specific information. The public privacy page still describes
processing from an earlier service state. Verify the rendered routes, link
ownership, language and effective content separately on each target.

[Existing privacy notice](https://www.stadt-land-klima.de/datenschutz) ·
[Section 25 TDDDG](https://www.gesetze-im-internet.de/ttdsg/__25.html) ·
[Section 38 BDSG](https://www.gesetze-im-internet.de/bdsg_2018/__38.html)
