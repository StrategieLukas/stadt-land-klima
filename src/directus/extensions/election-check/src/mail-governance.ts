import { createHash, randomUUID } from "node:crypto";
import type { Knex } from "knex";
import { ActionValidationError } from "./validationError.ts";

const APPROVALS = "election_mail_approvals";
const DELIVERIES = "election_mail_deliveries";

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

export async function reserveDispatch(
  database: Knex,
  input: {
    election: string | number;
    actor: string;
    kind: string;
    digest: string;
    recipients: Recipient[];
    test: boolean;
  },
) {
  return database.transaction(async (trx) => {
    await trx.raw("SELECT pg_advisory_xact_lock(hashtext(?))", ["slk-election-mail"]);
    if (
      !input.test &&
      !(await trx("elections").where({ id: input.election, is_approved: true }).forShare().first("id"))
    ) {
      throw new ActionValidationError("Dieser Wahlcheck muss vor dem Versand freigegeben werden.");
    }
    const approval = input.test
      ? null
      : await trx(APPROVALS)
          .where({ election: input.election })
          .orderBy("approved_at", "desc")
          .orderBy("id", "desc")
          .first("id", "approval_digest");
    if (!input.test && approval?.approval_digest !== input.digest) {
      throw new ActionValidationError(
        "Die Wahlunterlagen, Texte oder Empfänger:innen müssen erneut freigegeben werden.",
      );
    }

    const prior = input.test
      ? []
      : await trx(DELIVERIES)
          .where({ election: input.election, mail_kind: input.kind })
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
    return new Map(rows.map(({ candidate, id }) => [candidate, id]));
  });
}

export async function recordDispatchOutcome(database: Knex, id: string, state: "accepted" | "uncertain") {
  await database(DELIVERIES).where({ id, delivery_state: "reserved" }).update({
    delivery_state: state,
    completed_at: database.fn.now(),
  });
}
