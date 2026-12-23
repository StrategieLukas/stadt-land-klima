import { ActionValidationError, DuplicateRecipientsError, type DuplicateRecipient } from "../validationError.ts";
import { extensionLog } from "../../../shared/securityLogger.ts";
import crypto from "node:crypto";
import type { Accountability, ApiExtensionContext } from "@directus/types";
import { HtmlValidate } from "html-validate";
import type { Knex } from "knex";
import {
  blockRemainingDeliveries,
  checkMailPublication,
  assertElectionMailEnabled,
  handoffCandidate,
  isLiveThankYou,
  latestApproval,
  type ElectionPublication,
  publicationMessage,
  sendBeforePublication,
  dispatchDigest,
  recordDispatchOutcome,
  reserveDispatch,
} from "../mail-governance.ts";

type GetSchema = ApiExtensionContext["getSchema"];
type Logger = ApiExtensionContext["logger"];
type Services = ApiExtensionContext["services"];

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface HandlerContext {
  logger: Logger;
  accountability: Accountability;
  services: Services;
  getSchema: GetSchema;
  env: ApiExtensionContext["env"];
  data: Record<string, unknown>;
  database: Knex;
}

interface HandlerInput {
  election_id: string | number;
  test_mode?: boolean;
  mail_type?: CandidateMailType;
}

type CandidateMailType = "invitation" | "reminder" | "thank_you";

interface Election extends ElectionPublication {
  id: string | number;
  descriptor?: string;
  is_party_election?: boolean | null;
  response_cutoff_date?: string | null;
  candidate_email_cc?: string | null;
  candidate_email_subject?: string | null;
  candidate_email_template?: string | null;
  candidate_reminder_email_subject?: string | null;
  candidate_reminder_email_template?: string | null;
  candidate_thank_you_email_subject?: string | null;
  candidate_thank_you_email_template?: string | null;
  candidate_email_reply_to?: string | null;
  custom_logo?: string | { id?: string | null } | null;
  already_generated_questions?: boolean;
  already_sent_mails?: boolean;
  already_sent_reminder_mails?: boolean;
  already_sent_thank_you_mails?: boolean;
  is_approved?: boolean | null;
  localteam?: { municipality_name?: string } | null;
}

interface Candidate {
  id: string | number;
  name?: string | null;
  salutation?: "frau" | "herr" | "neutral" | null;
  party?: string | null;
  email?: string | null;
  access_token?: string | null;
  has_answered?: boolean | null;
}

interface SendableCandidate extends Candidate {
  email: string;
}

interface CandidateMailSummary {
  id: string | number;
  name: string;
  email: string | null;
  message?: string;
}

interface SendResult {
  interrupted: boolean;
  success: boolean;
  testMode: boolean;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  totalCandidates: number;
  eligibleCandidates: number;
  mailType: CandidateMailType;
  errors: string[];
  sent: CandidateMailSummary[];
  failed: CandidateMailSummary[];
  skipped: CandidateMailSummary[];
  election_id: string | number;
  testRecipient?: string;
  selectedCandidate?: CandidateMailSummary;
  updated_data?: Record<string, unknown>;
}

interface MailConfiguration {
  subject: string;
  template: string;
  sentFlag: "already_sent_mails" | "already_sent_reminder_mails" | "already_sent_thank_you_mails";
  emptyRecipientsMessage: string;
  label: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const MIN_QUESTIONS = 7;
const MIN_CANDIDATES = 2;
const ALWAYS_CC = "info@stadt-land-klima.de";
const DISPATCH_REPORT_RECIPIENT = "wahlcheck@stadt-land-klima.de";
const EMAIL_PATTERN = /^[A-Za-z0-9_!#$%&'*+/=?`{|}~^.-]+@[A-Za-z0-9.-]+$/;
const STADT_LAND_KLIMA_LOGO_CONTENT_ID = "stadt-land-klima-logo@stadt-land-klima.de";
// PNG rendition of frontend/assets/images/Stadt-Land-Klima-Logo.svg. Keeping it
// in the bundle makes the inline logo independent of a deployment's file IDs.
const STADT_LAND_KLIMA_LOGO_PNG_BASE64 =
  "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";
const CUSTOM_LOGO_CONTENT_ID = "wahlcheck-logo@stadt-land-klima.de";
const HTML_PLACEHOLDER_PATTERN = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;
const RAW_HTML_PLACEHOLDERS = new Set(["stadt_land_klima_logo", "custom_logo"]);
const SUBJECT_PLACEHOLDERS = new Set([
  "candidate_name",
  "candidate_salutation",
  "municipality_name",
  "election_descriptor",
  "cutoff_date",
  "personal_link",
  "projectName",
]);
const PARTY_LABELS: Record<string, string> = {
  parteilos: "parteilos",
  Union: "CDU/CSU",
  AfD: "AfD",
  SPD: "SPD",
  Gruene: "Grüne",
  Linke: "Die Linke",
  BSW: "BSW",
  FDP: "FDP",
  Volt: "Volt",
  PARTEI: "Die PARTEI",
  FW: "Freie Wähler",
  Oedp: "ÖDP",
  Piraten: "Piraten",
  Klimaliste: "Klimaliste",
  Tierschutzpartei: "Tierschutzpartei",
  ParteiDesFortschritts: "Partei des Fortschritts",
  Tierschutzallianz: "Tierschutzallianz",
  Gartenpartei: "Gartenpartei",
  Humanisten: "Humanisten",
  Losdemokratie: "Losdemokratie",
  FBU: "Freie Bürgerliche Union",
  BuendnisC: "Bündnis C",
  Handwerkerpartei: "Handwerkerpartei",
  LobbyistenFuerKinder: "Lobbyisten für Kinder",
  Sonstige: "Sonstige",
};
const LAST_NAME_PARTICLES = new Set([
  "da",
  "das",
  "de",
  "del",
  "della",
  "den",
  "der",
  "di",
  "dos",
  "du",
  "la",
  "le",
  "ten",
  "ter",
  "van",
  "von",
  "zu",
  "zum",
  "zur",
]);
const htmlValidator = new HtmlValidate({
  rules: {
    "close-order": "error",
    "no-dup-attr": "error",
  },
});
function formatCutoffDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;

  // The stored value is a calendar date; the deadline is its Berlin end of day.
  return `${match[3]}.${match[2]}.${match[1]}, 23:59`;
}

function uniqueValues(values: string[]): string[] {
  return [...new Set(values)];
}

function normalizeEmail(value?: string | null): string | null {
  const email = value?.trim() ?? "";
  return email.length > 0 ? email : null;
}

// Check the full election before response, retry and ledger filters. A partial
// send would leave the operator unable to correct and retry the whole batch.
function checkRecipientAddresses(candidates: Candidate[]) {
  const groups = new Map<string, DuplicateRecipient["candidates"]>();
  for (const candidate of candidates) {
    const email = normalizeEmail(candidate.email)?.toLowerCase();
    if (!email) continue;
    const group = groups.get(email) ?? [];
    group.push({ id: candidate.id, name: candidateDisplayName(candidate) });
    groups.set(email, group);
  }
  const duplicates = Array.from(groups, ([email, candidates]) => ({ email, candidates })).filter(
    ({ candidates }) => candidates.length > 1,
  );
  if (duplicates.length) throw new DuplicateRecipientsError(duplicates);
}

function getMailConfiguration(election: Election, mailType: CandidateMailType): MailConfiguration {
  const participantPlural = election.is_party_election ? "Parteien" : "Kandidat:innen";

  if (mailType === "reminder") {
    return {
      subject: election.candidate_reminder_email_subject?.trim() ?? "",
      template: election.candidate_reminder_email_template?.trim() ?? "",
      sentFlag: "already_sent_reminder_mails",
      emptyRecipientsMessage: `Alle ${participantPlural} haben bereits Antworten eingereicht.`,
      label: "Reminder-E-Mail",
    };
  }

  if (mailType === "thank_you") {
    return {
      subject: election.candidate_thank_you_email_subject?.trim() ?? "",
      template: election.candidate_thank_you_email_template?.trim() ?? "",
      sentFlag: "already_sent_thank_you_mails",
      emptyRecipientsMessage: `Noch keine ${participantPlural} haben Antworten eingereicht.`,
      label: "Dankes-E-Mail",
    };
  }

  return {
    subject: election.candidate_email_subject?.trim() ?? "",
    template: election.candidate_email_template?.trim() ?? "",
    sentFlag: "already_sent_mails",
    emptyRecipientsMessage: `Für diese Wahl sind keine ${participantPlural} vorhanden.`,
    label: "Einladungs-E-Mail",
  };
}

function isEligibleCandidate(candidate: Pick<Candidate, "has_answered">, mailType: CandidateMailType): boolean {
  if (mailType === "reminder") return candidate.has_answered !== true;
  if (mailType === "thank_you") return candidate.has_answered === true;
  return true;
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character]!,
  );
}

function renderTemplate(template: string, variables: Record<string, string>): string {
  return template.replace(HTML_PLACEHOLDER_PATTERN, (placeholder, name: string) => {
    const value = variables[name];
    if (value === undefined) return placeholder;

    return RAW_HTML_PLACEHOLDERS.has(name) ? value : escapeHtml(value);
  });
}

function renderSubject(template: string, variables: Record<string, string>): string {
  return template.replace(HTML_PLACEHOLDER_PATTERN, (placeholder, name: string) => {
    const value = variables[name];
    return value === undefined ? placeholder : value.replace(/[\r\n]+/g, " ");
  });
}

function unresolvedPlaceholders(value: string): string[] {
  return [...value.matchAll(HTML_PLACEHOLDER_PATTERN)].map((match) => match[1]!);
}

function placeholderNames(value: string): string[] {
  return uniqueValues(unresolvedPlaceholders(value));
}

function usesPlaceholder(template: string, name: string): boolean {
  return new RegExp(`\\{\\{\\s*${name}\\s*\\}\\}`).test(template);
}

function logoCell(contentId: string, alt: string): string {
  return `<td align="center" valign="middle" style="padding: 0 8px;">
  <img src="cid:${contentId}" alt="${escapeHtml(alt)}" width="240" height="100" style="display: block; width: 100%; max-width: 240px; height: 100px; object-fit: contain; border: 0;" />
</td>`;
}

function templateVariables(
  candidate: Candidate,
  isPartyElection: boolean,
  municipalityName: string,
  electionDescriptor: string,
  cutoffDate: string,
  personalLink: string,
  customLogoAvailable: boolean,
): Record<string, string> {
  return {
    candidate_name: isPartyElection ? candidatePartyLabel(candidate.party) : (candidate.name ?? ""),
    candidate_salutation: candidateSalutation(candidate, isPartyElection),
    municipality_name: municipalityName,
    election_descriptor: electionDescriptor,
    cutoff_date: cutoffDate,
    personal_link: personalLink,
    projectName: "Klimawahlcheck",
    stadt_land_klima_logo: logoCell(STADT_LAND_KLIMA_LOGO_CONTENT_ID, "Stadt.Land.Klima!"),
    custom_logo: customLogoAvailable ? logoCell(CUSTOM_LOGO_CONTENT_ID, "Logo des Klimawahlchecks") : "",
  };
}

async function validateCandidateEmailHtml(html: string): Promise<void> {
  const requiredElements = [
    ["<!doctype", "Dokumenttyp (<!doctype html>)"],
    ["<html", "<html>"],
    ["<head", "<head>"],
    ["<title", "<title>"],
    ["<body", "<body>"],
  ] as const;
  const lowerHtml = html.toLowerCase();
  const missing = requiredElements.filter(([needle]) => !lowerHtml.includes(needle)).map(([, label]) => label);

  if (missing.length > 0) {
    throw new ActionValidationError(`Die HTML-Vorlage ist unvollständig. Es fehlen: ${missing.join(", ")}.`);
  }

  const report = await htmlValidator.validateString(html);
  if (report.valid) return;

  const messages = report.results
    .flatMap((result) => result.messages)
    .slice(0, 5)
    .map((message) => {
      const position = message.line ? `Zeile ${message.line}: ` : "";
      return `${position}${message.message}`;
    });

  throw new ActionValidationError(`Die HTML-Vorlage ist ungültig. ${messages.join(" ")}`);
}

function candidateDisplayName(candidate: Candidate): string {
  return candidate.name?.trim() || candidatePartyLabel(candidate.party) || `Kandidat:in ${candidate.id}`;
}

function candidatePartyLabel(party?: string | null): string {
  const value = party?.trim() ?? "";
  return PARTY_LABELS[value] ?? value;
}

function candidateLastName(name?: string | null): string {
  const nameParts = name?.trim().split(/\s+/).filter(Boolean) ?? [];
  if (nameParts.length === 0) return "";

  let lastNameStart = nameParts.length - 1;
  while (lastNameStart > 0 && LAST_NAME_PARTICLES.has(nameParts[lastNameStart - 1]!.toLocaleLowerCase("de-DE"))) {
    lastNameStart -= 1;
  }

  return nameParts.slice(lastNameStart).join(" ");
}

function candidateSalutation(candidate: Candidate, isPartyElection: boolean): string {
  if (isPartyElection) {
    const party = candidatePartyLabel(candidate.party);
    return party ? `Sehr geehrte Mitglieder der ${party}` : "Sehr geehrte Mitglieder der Partei";
  }

  const fullName = candidate.name?.trim().replace(/\s+/g, " ") ?? "";
  const lastName = candidateLastName(candidate.name);

  if (candidate.salutation === "frau") {
    return lastName ? `Sehr geehrte Frau ${lastName}` : "Sehr geehrte Frau";
  }

  if (candidate.salutation === "herr") {
    return lastName ? `Sehr geehrter Herr ${lastName}` : "Sehr geehrter Herr";
  }

  return fullName ? `Guten Tag ${fullName}` : "Guten Tag";
}

function summarizeCandidate(candidate: Candidate, message?: string): CandidateMailSummary {
  return {
    id: candidate.id,
    name: candidateDisplayName(candidate),
    email: normalizeEmail(candidate.email),
    ...(message ? { message } : {}),
  };
}

function formatFailure(summary: CandidateMailSummary): string {
  const recipient = summary.email ? `${summary.name} <${summary.email}>` : summary.name;

  return `${recipient}: ${summary.message ?? "Unbekannter Fehler"}`;
}

function reportRecipientName(candidate: Candidate, isPartyElection: boolean): string {
  if (!isPartyElection) return candidateDisplayName(candidate);
  const party = candidatePartyLabel(candidate.party);
  if (party && party !== "Sonstige") return party;
  return candidate.name?.trim() || `${party || "Partei"} (Eintrag ${candidate.id})`;
}

function dispatchReport(
  election: Election,
  mailLabel: string,
  attempts: ReadonlyArray<{ name: string; accepted: boolean }>,
) {
  const electionName = election.descriptor?.trim().replace(/\s+/gu, " ") || `Wahl ${election.id}`;
  const subject = `Wahlcheck-Versandbericht – ${electionName} – ${mailLabel}`;
  const scope = election.is_party_election ? "Partei" : "Kandidat:in";
  const notice =
    "„Vom Mailserver angenommen“ bestätigt die erste Übergabe. Bitte weiterhin auf Unzustellbarkeitsmeldungen " +
    "(z. B. vom Mailer-Daemon) und andere Rückläufer achten.";
  const rows = attempts.map(({ name, accepted }) => ({
    name,
    status: accepted ? "Vom Mailserver angenommen" : "Versand nicht bestätigt",
  }));
  return {
    to: DISPATCH_REPORT_RECIPIENT,
    subject,
    text: [
      subject,
      [`${scope}\tErgebnis beim Versand`, ...rows.map(({ name, status }) => `${name}\t${status}`)].join("\n"),
      notice,
    ].join("\n\n"),
    html: `<!doctype html>
<html lang="de">
<head><meta charset="utf-8"><title>${escapeHtml(subject)}</title></head>
<body>
  <h1>${escapeHtml(subject)}</h1>
  <table cellpadding="8" style="border-collapse: collapse">
    <thead><tr><th scope="col" align="left">${scope}</th><th scope="col" align="left">Ergebnis beim Versand</th></tr></thead>
    <tbody>${rows
      .map(({ name, status }) => `<tr><th scope="row" align="left">${escapeHtml(name)}</th><td>${status}</td></tr>`)
      .join("\n")}</tbody>
  </table>
  <p>${notice}</p>
</body>
</html>`,
  };
}

export async function readDispatchInputs(database: Knex, electionId: string | number) {
  const [election, questions, candidates] = await Promise.all([
    database("elections as e")
      .leftJoin("localteams as team", "team.id", "e.localteam")
      .leftJoin("directus_files as logo", "logo.id", "e.custom_logo")
      .where("e.id", electionId)
      .first(
        "e.id",
        "e.descriptor",
        "e.is_party_election",
        "e.is_approved",
        "e.is_public",
        "e.has_been_public",
        "e.already_sent_mails",
        "e.already_sent_reminder_mails",
        "e.already_sent_thank_you_mails",
        "e.custom_logo",
        "e.candidate_email_reply_to",
        "e.candidate_email_subject",
        "e.candidate_email_template",
        "e.candidate_reminder_email_subject",
        "e.candidate_reminder_email_template",
        "e.candidate_thank_you_email_subject",
        "e.candidate_thank_you_email_template",
        "team.municipality_name",
        "logo.modified_on as custom_logo_modified",
        database.raw("e.response_cutoff_date::text as response_cutoff_date"),
      ) as Promise<(Election & { municipality_name?: string }) | undefined>,
    database("questions")
      .where({ election: electionId, status: "published" })
      .select("id", "title", "thesis", "background_information", "sector")
      .orderBy("id"),
    database("candidate")
      .where({ election: electionId })
      .select("id", "name", "salutation", "party", "email", "access_token", "has_answered")
      .orderBy("id") as Promise<Candidate[]>,
  ]);
  if (!election) throw new ActionValidationError("Diese Wahl wurde nicht gefunden.");
  const {
    already_sent_mails: _invitations,
    already_sent_reminder_mails: _reminders,
    already_sent_thank_you_mails: _thanks,
    is_approved: _approved,
    // Publishing must not change the approved recipients, templates or questions.
    is_public: _public,
    has_been_public: _published,
    ...messageSettings
  } = election;
  const snapshot = {
    settings: messageSettings,
    questions,
    recipients: candidates.map(({ has_answered: _answered, access_token: _token, ...candidate }) => candidate),
  };
  return { election, questions, candidates, snapshot };
}

async function loadInlineAttachment(
  assetId: string,
  contentId: string,
  fallbackFilename: string,
  assetsSvc: InstanceType<Services["AssetsService"]>,
): Promise<{
  content: Buffer;
  filename: string;
  contentType: string;
  cid: string;
}> {
  const { stream, file } = await assetsSvc.getAsset(assetId);
  const chunks: Buffer[] = [];

  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }

  return {
    content: Buffer.concat(chunks),
    filename: file.filename_download || fallbackFilename,
    contentType: file.type || "application/octet-stream",
    cid: contentId,
  };
}

// ---------------------------------------------------------------------------
// Main handler
// ---------------------------------------------------------------------------

export default {
  id: "operation-send-candidate-mails",
  handler: async (
    { election_id, test_mode = false, mail_type = "invitation" }: HandlerInput,
    { logger, accountability, services, getSchema, env, database }: HandlerContext,
  ): Promise<SendResult> => {
    const actor = accountability?.user;
    assertElectionMailEnabled(env.ELECTION_MAIL_DISABLED);
    if (!actor) throw new ActionValidationError("Der Wahlcheck-Mailversand ist deaktiviert.");
    if (typeof test_mode !== "boolean" || !["invitation", "reminder", "thank_you"].includes(mail_type))
      throw new ActionValidationError("Unbekannte Versandart.");
    const schema = await getSchema();
    const sysAcc = { ...accountability, admin: true };
    const { AssetsService, ItemsService, MailService } = services;

    const electionSvc = new ItemsService("elections", { schema, accountability: sysAcc });
    const assetsSvc = new AssetsService({ schema, accountability: sysAcc });
    const mailSvc = new MailService({ schema, accountability: sysAcc });

    // -----------------------------------------------------------------------
    // 1. Load election
    // -----------------------------------------------------------------------

    await new ItemsService("elections", { schema, accountability }).readOne(election_id, {
      fields: ["id", "action_buttons"],
    });
    const { election, questions, candidates, snapshot } = await readDispatchInputs(database, election_id);

    checkMailPublication(election, mail_type, test_mode);
    checkRecipientAddresses(candidates);
    if (!test_mode && election.is_approved !== true) {
      throw new ActionValidationError("Dieser Wahlcheck muss vor dem Versand freigegeben werden.");
    }

    const municipalityName = election.municipality_name;
    const mailConfiguration = getMailConfiguration(election, mail_type);

    // -----------------------------------------------------------------------
    // 2. Pre-flight checks
    // -----------------------------------------------------------------------

    if (!election.response_cutoff_date) {
      throw new ActionValidationError(
        "Please set a response cutoff date (response_cutoff_date) on the election before sending invitations.",
      );
    }

    // A batch flag cannot prove the destination of an individual invitation.
    const acceptedRecipients = async (kind: string, db: Knex = database) => {
      const accepted = await db("election_mail_deliveries")
        .where({ election: election_id, mail_kind: kind, delivery_state: "accepted" })
        .select("candidate", "recipient");
      return new Map<string, string>(accepted.map(({ candidate, recipient }) => [String(candidate), recipient]));
    };
    const liveThanks = isLiveThankYou(mail_type, test_mode);
    const liveReminder = mail_type === "reminder" && !test_mode;
    if (
      mail_type !== "invitation" &&
      !election.already_sent_mails &&
      !liveReminder &&
      !(liveThanks && (election.is_public || election.has_been_public))
    ) {
      throw new ActionValidationError(
        "Die Einladungs-E-Mails müssen versendet worden sein, bevor diese E-Mails versendet werden können.",
      );
    }
    const acceptedInvitations = liveThanks || liveReminder ? await acceptedRecipients("invitation") : undefined;

    if (!test_mode && mail_type !== "invitation" && election[mailConfiguration.sentFlag]) {
      throw new ActionValidationError(`${mailConfiguration.label} wurde bereits versendet.`);
    }

    if (!test_mode && mail_type === "invitation" && election.already_sent_mails) {
      const recorded = await database("election_mail_deliveries")
        .where({ election: election_id, mail_kind: "invitation" })
        .first("id");
      if (!recorded)
        throw new ActionValidationError("Bitte prüfe den bisherigen Einladungsversand vor einer Wiederholung.");
    }

    const candidateEmailTemplate = mailConfiguration.template;
    if (!candidateEmailTemplate) {
      throw new ActionValidationError(
        `Die HTML-Vorlage für die ${mailConfiguration.label} ist leer. Es wurden keine E-Mails versendet.`,
      );
    }

    const candidateEmailSubjectTemplate = mailConfiguration.subject;
    if (!candidateEmailSubjectTemplate) {
      throw new ActionValidationError(
        `Der Betreff für die ${mailConfiguration.label} ist leer. Es wurden keine E-Mails versendet.`,
      );
    }

    if (/[\r\n]/.test(candidateEmailSubjectTemplate)) {
      throw new ActionValidationError(
        "Der Betreff für Kandidierenden-E-Mails darf keinen Zeilenumbruch enthalten. Es wurden keine E-Mails versendet.",
      );
    }

    const municipality = municipalityName?.trim() ?? "";
    const cutoffFormatted = formatCutoffDate(election.response_cutoff_date);
    const frontendBaseUrl = env.FRONTEND_BASE_URL?.trim().replace(/\/+$/, "");
    if (!frontendBaseUrl) {
      throw new Error("Server misconfiguration: FRONTEND_BASE_URL is not set. Es wurden keine E-Mails versendet.");
    }
    const customLogoId = typeof election.custom_logo === "string" ? election.custom_logo : election.custom_logo?.id;
    const previewVariables = templateVariables(
      election.is_party_election
        ? { id: "preview", party: "Gruene" }
        : { id: "preview", name: "Max Mustermann", salutation: "herr" },
      election.is_party_election === true,
      municipality,
      election.descriptor?.trim() ?? "",
      cutoffFormatted,
      `${frontendBaseUrl}/elections/thesen/preview`,
      Boolean(customLogoId),
    );
    const previewHtml = renderTemplate(candidateEmailTemplate, previewVariables);
    const unknownHtmlPlaceholders = unresolvedPlaceholders(previewHtml);

    if (unknownHtmlPlaceholders.length > 0) {
      throw new ActionValidationError(
        `Die HTML-Vorlage enthält unbekannte Platzhalter: ${uniqueValues(unknownHtmlPlaceholders).join(", ")}. Es wurden keine E-Mails versendet.`,
      );
    }

    await validateCandidateEmailHtml(previewHtml);

    const unsupportedSubjectPlaceholders = placeholderNames(candidateEmailSubjectTemplate).filter(
      (name) => !SUBJECT_PLACEHOLDERS.has(name),
    );

    if (unsupportedSubjectPlaceholders.length > 0) {
      throw new ActionValidationError(
        `Der E-Mail-Betreff enthält nicht unterstützte Platzhalter: ${unsupportedSubjectPlaceholders.join(", ")}. Es wurden keine E-Mails versendet.`,
      );
    }

    const previewSubject = renderSubject(candidateEmailSubjectTemplate, previewVariables).trim();
    const unknownSubjectPlaceholders = unresolvedPlaceholders(previewSubject);

    if (unknownSubjectPlaceholders.length > 0) {
      throw new ActionValidationError(
        `Der E-Mail-Betreff enthält unbekannte Platzhalter: ${uniqueValues(unknownSubjectPlaceholders).join(", ")}. Es wurden keine E-Mails versendet.`,
      );
    }

    if (!previewSubject) {
      throw new ActionValidationError(
        "Der konfigurierte E-Mail-Betreff ergibt einen leeren Wert. Es wurden keine E-Mails versendet.",
      );
    }

    if (questions.length < MIN_QUESTIONS) {
      throw new ActionValidationError(
        `Only ${questions.length} published question(s) found; at least ${MIN_QUESTIONS} are required.`,
      );
    }

    if (candidates.length < MIN_CANDIDATES) {
      throw new ActionValidationError(
        `Only ${candidates.length} candidate(s) found; at least ${MIN_CANDIDATES} are required.`,
      );
    }

    const respondents = candidates.filter((candidate) => isEligibleCandidate(candidate, mail_type));
    if (!respondents.length) throw new ActionValidationError(mailConfiguration.emptyRecipientsMessage);

    const sent: CandidateMailSummary[] = [];
    const failed: CandidateMailSummary[] = [];
    const skipped: CandidateMailSummary[] = [];
    const eligibleCandidates = respondents.filter((candidate) => {
      if (!acceptedInvitations) return true;
      const accepted = acceptedInvitations.get(String(candidate.id));
      if (accepted && accepted === normalizeEmail(candidate.email)?.toLowerCase()) return true;
      skipped.push(
        summarizeCandidate(
          candidate,
          accepted
            ? "Die bestätigte Einladung ging an eine andere E-Mail-Adresse."
            : "Für diesen Eintrag liegt keine bestätigte Einladung vor.",
        ),
      );
      return false;
    });
    if (!eligibleCandidates.length) {
      return {
        success: false,
        interrupted: false,
        testMode: false,
        sentCount: 0,
        failedCount: 0,
        skippedCount: skipped.length,
        totalCandidates: candidates.length,
        eligibleCandidates: 0,
        mailType: mail_type,
        errors: [],
        sent,
        failed,
        skipped,
        election_id,
      };
    }
    const sendableCandidates: SendableCandidate[] = [];

    if (!test_mode) {
      for (const candidate of eligibleCandidates) {
        const email = normalizeEmail(candidate.email);

        if (!email) {
          skipped.push(summarizeCandidate(candidate, "Keine E-Mail-Adresse hinterlegt."));
          continue;
        }

        if (!EMAIL_PATTERN.test(email)) {
          failed.push(summarizeCandidate({ ...candidate, email }, "Ungültige E-Mail-Adresse."));
          continue;
        }

        sendableCandidates.push({ ...candidate, email });
      }
    }

    const selectedCandidate = test_mode ? eligibleCandidates[crypto.randomInt(eligibleCandidates.length)]! : undefined;
    const candidatesToSend = selectedCandidate ? [selectedCandidate] : sendableCandidates;

    // -----------------------------------------------------------------------
    // 3. Ensure all candidates have stable access tokens
    // -----------------------------------------------------------------------

    const replyTo = normalizeEmail(election.candidate_email_reply_to);
    if (replyTo && !EMAIL_PATTERN.test(replyTo)) throw new ActionValidationError("Die Antwortadresse ist ungültig.");
    const attachments: Array<{
      content: Buffer;
      filename: string;
      contentType: string;
      cid: string;
    }> = [];

    if (usesPlaceholder(candidateEmailTemplate, "stadt_land_klima_logo")) {
      attachments.push({
        content: Buffer.from(STADT_LAND_KLIMA_LOGO_PNG_BASE64, "base64"),
        filename: "stadt-land-klima-logo.png",
        contentType: "image/png",
        cid: STADT_LAND_KLIMA_LOGO_CONTENT_ID,
      });
    }

    if (customLogoId && usesPlaceholder(candidateEmailTemplate, "custom_logo")) {
      attachments.push(await loadInlineAttachment(customLogoId, CUSTOM_LOGO_CONTENT_ID, "wahlcheck-logo", assetsSvc));
    }

    const digest = dispatchDigest({ ...snapshot, origin: frontendBaseUrl });
    const reservation = await reserveDispatch(database, {
      election: election_id,
      actor,
      kind: mail_type,
      digest,
      test: test_mode,
      async prepare(trx, pending) {
        const candidateSvc = new ItemsService("candidate", { schema, accountability: sysAcc, knex: trx });
        for (const candidate of candidatesToSend) {
          if (candidate.access_token || !pending.has(String(candidate.id))) continue;
          const token = crypto.randomUUID();
          await candidateSvc.updateOne(candidate.id, { access_token: token });
          candidate.access_token = token;
        }
      },
      recipients: candidatesToSend.map((candidate) => ({
        candidate: candidate.id,
        recipient: test_mode ? ALWAYS_CC : normalizeEmail(candidate.email)!,
      })),
    });
    const pending = candidatesToSend.filter((candidate) => {
      if (reservation.has(String(candidate.id))) return true;
      skipped.push(summarizeCandidate(candidate, "Für diesen Versand bereits berücksichtigt."));
      return false;
    });

    // -----------------------------------------------------------------------
    // 4. Send mails
    // -----------------------------------------------------------------------

    const attempts: Array<{ name: string; accepted: boolean }> = [];
    let recipientChanged = false;
    let blockedFrom: number | undefined;
    let blockReason = publicationMessage;
    for (const [index, candidate] of pending.entries()) {
      const recipient = test_mode ? ALWAYS_CC : normalizeEmail(candidate.email);
      if (!recipient) {
        failed.push(summarizeCandidate(candidate, "Keine E-Mail-Adresse hinterlegt."));
        continue;
      }

      const personalLink = test_mode
        ? `${frontendBaseUrl}/elections/thesen/preview`
        : `${frontendBaseUrl}/elections/thesen#token=${encodeURIComponent(candidate.access_token ?? "")}`;
      const variables = templateVariables(
        candidate,
        election.is_party_election === true,
        municipality,
        election.descriptor?.trim() ?? "",
        cutoffFormatted,
        personalLink,
        Boolean(customLogoId),
      );
      const candidateEmailHtml = renderTemplate(candidateEmailTemplate, variables);
      const candidateEmailSubject = renderSubject(candidateEmailSubjectTemplate, variables).trim();

      const send = () =>
        mailSvc.send({
          to: recipient,
          ...(replyTo ? { replyTo } : {}),
          ...(attachments.length > 0 ? { attachments } : {}),
          subject: candidateEmailSubject,
          html: candidateEmailHtml,
        });
      let accepted = false;
      try {
        const outcome = await handoffCandidate(
          database,
          {
            election: election_id,
            candidate: candidate.id,
            kind: mail_type,
            digest,
            test: test_mode,
          },
          (row) =>
            normalizeEmail(row.email) === recipient &&
            row.access_token === candidate.access_token &&
            isEligibleCandidate(row, mail_type),
          send,
        );
        if (outcome === "changed") {
          recipientChanged = true;
          await blockRemainingDeliveries(database, [reservation.get(String(candidate.id))!]);
          skipped.push(summarizeCandidate(candidate, "Empfangsadresse oder Teilnahmestatus hat sich geändert."));
          continue;
        }
        if (outcome !== "accepted") {
          if (outcome === "revoked") blockReason = "Die Versandfreigabe ist nicht mehr aktuell.";
          blockedFrom = index;
          break;
        }
        accepted = true;
        await recordDispatchOutcome(database, reservation.get(String(candidate.id))!, "accepted");

        sent.push(summarizeCandidate({ ...candidate, email: recipient }));
        extensionLog(logger, "info", "directus.election.mail_sent", {
          resource: "candidate",
          resourceId: candidate.id,
          outcome: "success",
        });
      } catch {
        await recordDispatchOutcome(database, reservation.get(String(candidate.id))!, "uncertain");
        const failedCandidate = summarizeCandidate(
          { ...candidate, email: recipient },
          "Der Versand konnte nicht bestätigt werden.",
        );

        failed.push(failedCandidate);
        extensionLog(logger, "error", "directus.election.mail_delivery_failed", {
          resource: "candidate",
          resourceId: candidate.id,
          outcome: "failed",
        });
      }
      if (!test_mode) {
        attempts.push({ name: reportRecipientName(candidate, election.is_party_election === true), accepted });
      }
    }

    // -----------------------------------------------------------------------
    // 5. Persist result
    // -----------------------------------------------------------------------

    if (blockedFrom !== undefined) {
      const remaining = pending.slice(blockedFrom);
      await blockRemainingDeliveries(
        database,
        remaining.map(({ id }) => reservation.get(String(id))!),
      );
      for (const blocked of remaining) skipped.push(summarizeCandidate(blocked, blockReason));
      extensionLog(logger, "warn", "directus.election.mail_batch_stopped", {
        resource: "elections",
        resourceId: election_id,
        count: remaining.length,
        outcome: "rejected",
      });
    }

    // A retry can finish an interrupted batch, but a reservation alone is
    // never evidence of delivery. Keep uncertain handoffs non-retryable.
    const prior = candidatesToSend.filter((candidate) => !reservation.has(String(candidate.id)));
    const confirmed = !test_mode && prior.length ? await acceptedRecipients(mail_type) : undefined;
    const unconfirmed = prior.some(
      (candidate) => confirmed?.get(String(candidate.id)) !== normalizeEmail(candidate.email)?.toLowerCase(),
    );
    const interrupted =
      blockedFrom !== undefined ||
      recipientChanged ||
      (!test_mode && (unconfirmed || failed.length > 0 || candidatesToSend.length !== respondents.length));
    const delivered = !interrupted && failed.length === 0 && sent.length > 0;
    // A crash can leave a complete invitation ledger but no batch flag. The
    // operator's retry may repair only that flag, never release a reservation.
    const reconcile =
      !test_mode &&
      mail_type === "invitation" &&
      !election.already_sent_mails &&
      !interrupted &&
      pending.length === 0 &&
      prior.length === candidates.length;
    if (reconcile) {
      await database.transaction(async (trx) => {
        const current = await trx("elections")
          .where({ id: election_id })
          .forUpdate()
          .first("is_public", "has_been_public", "is_approved");
        checkMailPublication(current, mail_type, false);
        const latest = await readDispatchInputs(trx, election_id);
        const receipts = await acceptedRecipients("invitation", trx);
        if (
          !current?.is_approved ||
          (await latestApproval(trx, election_id))?.approval_digest !== digest ||
          dispatchDigest({ ...latest.snapshot, origin: frontendBaseUrl }) !== digest ||
          !latest.candidates.every(({ id, email }) => receipts.get(String(id)) === normalizeEmail(email)?.toLowerCase())
        )
          throw new ActionValidationError("Bitte prüfe die aktuelle Freigabe und die bestätigten Einladungen.");
        await new ItemsService("elections", { schema, accountability: sysAcc, knex: trx }).updateOne(election_id, {
          already_sent_mails: true,
        });
      });
      extensionLog(logger, "info", "directus.election.invitations_reconciled", {
        resource: "elections",
        resourceId: election_id,
        count: prior.length,
        outcome: "success",
      });
    } else if (!test_mode && delivered) {
      await electionSvc.updateOne(election_id, { [mailConfiguration.sentFlag]: true });
    } else if (!test_mode) {
      extensionLog(logger, "warn", "app.election-check.send-candidate-mails.api.degraded");
    }

    const success = delivered || reconcile;
    if (attempts.length) {
      try {
        // The internal summary is a separate email, including after a thank-you batch.
        await sendBeforePublication(database, election_id, () =>
          mailSvc.send(dispatchReport(election, mailConfiguration.label, attempts)),
        );
      } catch {
        extensionLog(logger, "error", "directus.election.mail_report_failed", {
          resource: "elections",
          resourceId: election_id,
          count: attempts.length,
          outcome: "failed",
        });
      }
    }

    const updatedElection = (await electionSvc.readOne(election_id, {
      fields: [
        "already_generated_questions",
        "already_sent_mails",
        "already_sent_reminder_mails",
        "already_sent_thank_you_mails",
      ],
    })) as Record<string, unknown>;

    const errors = failed.map(formatFailure);
    extensionLog(logger, "info", "directus.election.mail_batch_completed", {
      resource: "elections",
      resourceId: election_id,
      count: sent.length,
      outcome: success ? "success" : "failed",
    });

    return {
      success,
      interrupted,
      testMode: test_mode,
      sentCount: sent.length,
      failedCount: failed.length,
      skippedCount: skipped.length,
      totalCandidates: candidates.length,
      eligibleCandidates: eligibleCandidates.length,
      mailType: mail_type,
      errors,
      sent,
      failed,
      skipped,
      election_id,
      ...(test_mode
        ? {
            testRecipient: ALWAYS_CC,
            selectedCandidate: summarizeCandidate(selectedCandidate!),
          }
        : {}),
      updated_data: updatedElection,
    };
  },
};
