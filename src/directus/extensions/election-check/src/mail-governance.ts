import { createHash, randomUUID } from "node:crypto";
import type { Knex } from "knex";
import { ActionValidationError } from "./validationError.ts";

const APPROVALS = "election_mail_approvals";
const DELIVERIES = "election_mail_deliveries";

export type ElectionPublication = { is_public: boolean | null; has_been_public: boolean };
export const publicationMessage = "Nach der Veröffentlichung können nur noch Dankes-E-Mails versendet werden.";

// Directus coerces environment booleans. Refuse unknown values as well.
export function assertElectionMailEnabled(disabled: unknown) {
  if (disabled !== undefined && disabled !== false && disabled !== "false")
    throw new ActionValidationError("Der Wahlcheck-Mailversand ist deaktiviert.");
}

function isUnpublished(election: ElectionPublication | undefined) {
  return election?.has_been_public === false && (election.is_public === false || election.is_public === null);
}

export function isLiveThankYou(kind: string, test: boolean) {
  return kind === "thank_you" && test === false;
}

export function checkMailPublication(election: ElectionPublication | undefined, kind: string, test: boolean) {
  if (isLiveThankYou(kind, test)) return;
  if (!isUnpublished(election)) throw new ActionValidationError(publicationMessage);
}

/** Hold the row lock through one transport handoff. Publication can stop a batch between recipients. */
export async function sendBeforePublication(database: Knex, id: string | number, send: () => Promise<unknown>) {
  return database.transaction(async (trx) => {
    const election = await trx("elections").where({ id }).forShare().first("is_public", "has_been_public");
    if (!isUnpublished(election)) return false;
    await send();
    return true;
  });
}

export function dispatchDigest(snapshot: object) {
  return createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
}

export async function recordDispatchApproval(database: Knex, election: string, reviewer: string, snapshot: object) {
  await database(APPROVALS).insert({
    id: randomUUID(),
    election,
    reviewer,
    approval_digest: dispatchDigest(snapshot),
    snapshot: JSON.stringify(snapshot),
    approved_at: database.fn.now(),
  });
}

type Recipient = { candidate: string | number; recipient: string };

export function latestApproval(trx: Knex, election: string | number) {
  return trx(APPROVALS)
    .where({ election })
    .orderBy("approved_at", "desc")
    .orderBy("id", "desc")
    .first("id", "approval_digest");
}

// Keep eligibility and destination stable through one handoff. A recipient
// answering in the middle of a batch should not receive a late reminder.
export async function handoffCandidate(
  database: Knex,
  input: { election: string | number; candidate: string | number; kind: string; digest: string; test: boolean },
  eligible: (row: { email: string | null; has_answered: boolean | null; access_token: string | null }) => boolean,
  send: () => Promise<unknown>,
) {
  return database.transaction(async (trx) => {
    const current = await trx("elections")
      .where({ id: input.election })
      .forShare()
      .first("is_public", "has_been_public", "is_approved");
    if (!isLiveThankYou(input.kind, input.test) && !isUnpublished(current)) return "published";
    if (!input.test) {
      if (
        current?.is_approved !== true ||
        (await latestApproval(trx, input.election))?.approval_digest !== input.digest
      )
        return "revoked";
      const row = await trx("candidate")
        .where({ id: input.candidate, election: input.election })
        .forShare()
        .first("email", "has_answered", "access_token");
      if (!row || !eligible(row)) return "changed";
    }
    if ((await send()) == null) throw new Error("Election transport cancelled");
    return "accepted";
  });
}

export async function reserveDispatch(
  database: Knex,
  input: {
    election: string | number;
    actor: string;
    kind: string;
    digest: string;
    recipients: Recipient[];
    prepare?: (trx: Knex.Transaction, pending: ReadonlyMap<string, string>) => Promise<void>;
    test: boolean;
  },
) {
  return database.transaction(async (trx) => {
    await trx.raw("SELECT pg_advisory_xact_lock(hashtext(?))", ["slk-election-mail"]);
    const current = await trx("elections")
      .where({ id: input.election })
      .forShare()
      .first("is_approved", "is_public", "has_been_public");
    checkMailPublication(current, input.kind, input.test);
    if (!input.test && current?.is_approved !== true) {
      throw new ActionValidationError("Dieser Wahlcheck muss vor dem Versand freigegeben werden.");
    }
    const approval = input.test ? null : await latestApproval(trx, input.election);
    if (!input.test && approval?.approval_digest !== input.digest) {
      throw new ActionValidationError(
        "Die Wahlunterlagen, Texte oder Empfänger:innen müssen erneut freigegeben werden.",
      );
    }

    const prior = input.test
      ? []
      : await trx(DELIVERIES)
          .where({ election: input.election, mail_kind: input.kind })
          // Only a confirmed pre-transport block is safe to retry.
          .whereRaw("delivery_state IS DISTINCT FROM ?", ["blocked"])
          .whereIn(
            "candidate",
            input.recipients.map(({ candidate }) => String(candidate)),
          )
          .pluck("candidate");
    const reservedBefore = new Set(prior.map(String));
    const requested = input.recipients.filter(({ candidate }) => !reservedBefore.has(String(candidate)));
    const day = () => trx(DELIVERIES).where("reserved_at", ">", trx.raw("CURRENT_TIMESTAMP - INTERVAL '1 day'"));
    const count = async (query: Knex.QueryBuilder) =>
      Number((await query.clone().count<{ count: string }[]>("* as count"))[0]?.count);
    const [system, election, actor] = await Promise.all([
      count(day()),
      count(day().where({ election: input.election })),
      count(day().where({ actor: input.actor })),
    ]);
    if (system + requested.length > 1000 || election + requested.length > 150 || actor + requested.length > 150) {
      throw new ActionValidationError("Das Versandlimit für die letzten 24 Stunden ist erreicht.");
    }
    const dailyByAddress = new Map<string, number>();
    for (const { recipient } of requested) {
      const normalized = recipient.toLowerCase();
      const previous = dailyByAddress.get(normalized) ?? (await count(day().where({ recipient: normalized })));
      if (previous >= (input.test ? 10 : 3)) {
        throw new ActionValidationError("Für mindestens eine Adresse ist das Versandlimit erreicht.");
      }
      dailyByAddress.set(normalized, previous + 1);
    }
    const rows = requested.map(({ candidate, recipient }) => ({
      id: randomUUID(),
      election: input.election,
      candidate: String(candidate),
      actor: input.actor,
      approval: approval?.id ?? null,
      mail_kind: input.test ? "test" : input.kind,
      recipient: recipient.toLowerCase(),
      delivery_state: "reserved",
      reserved_at: trx.fn.now(),
    }));
    if (rows.length) await trx(DELIVERIES).insert(rows);
    const pending = new Map(rows.map(({ candidate, id }) => [candidate, id]));
    // Token preparation is still pre-transport. Roll back the entire reservation
    // on a failed write, never release an uncertain transport handoff.
    if (!input.test && pending.size) await input.prepare?.(trx, pending);
    return pending;
  });
}

export async function recordDispatchOutcome(database: Knex, id: string, state: "accepted" | "uncertain") {
  await database(DELIVERIES).where({ id, delivery_state: "reserved" }).update({
    delivery_state: state,
    completed_at: database.fn.now(),
  });
}

export async function blockRemainingDeliveries(database: Knex, ids: string[]) {
  await database(DELIVERIES).whereIn("id", ids).where({ delivery_state: "reserved" }).update({
    delivery_state: "blocked",
    completed_at: database.fn.now(),
  });
}
