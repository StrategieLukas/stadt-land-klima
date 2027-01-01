import { assertElectionMailEnabled, checkMailPublication } from "../mail-governance.ts";
import { ActionValidationError, DuplicateRecipientsError } from "../validationError.ts";
import { extensionLog, extensionError } from "../../../shared/securityLogger.ts";
import generateQuestions from "../generate-questions/api.js";
import sendCandidateMails from "../send-candidate-mails/api.js";
import type { Accountability, ApiExtensionContext } from "@directus/types";
import type { Router } from "express";
import type { Knex } from "knex";

type GetSchema = ApiExtensionContext["getSchema"];
type Logger = ApiExtensionContext["logger"];
type Services = ApiExtensionContext["services"];

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ActionContext {
  database: Knex;
  services: Services;
  getSchema: GetSchema;
  logger: Logger;
  env: ApiExtensionContext["env"];
}

interface ElectionForReview {
  already_generated_questions?: boolean | null;
  descriptor?: string | null;
  review_requested?: boolean | null;
  localteam?:
    | {
        id?: string | number | null;
        municipality_name?: string | null;
      }
    | string
    | number
    | null;
}

interface RequestReviewResult {
  success: boolean;
  alreadyRequested: boolean;
  emailSent: boolean;
  election_id: string | number;
  updated_data?: Record<string, unknown>;
}

interface PublicElection {
  id: string | number;
  is_public?: boolean | null;
}

// ---------------------------------------------------------------------------
// Helper: builds a consistent action route handler
// ---------------------------------------------------------------------------

function makeActionHandler<TResult>(
  name: string,
  run: (electionId: string | number, ctx: ActionContext & { accountability: Accountability }) => Promise<TResult>,
  ctx: ActionContext,
) {
  return async (req: any, res: any) => {
    const { election_id } = req.body as { election_id?: string | number };

    if (!election_id) {
      return res.status(400).json({ error: "Missing required field: election_id" });
    }

    const schema = await ctx.getSchema();

    try {
      const userElectionSvc = new ctx.services.ItemsService("elections", {
        schema,
        accountability: req.accountability,
      });
      // Requiring the action interface field prevents read-only frontend tokens
      // from invoking privileged election actions merely because they can read
      // the public election record.
      await userElectionSvc.readOne(election_id, { fields: ["id", "action_buttons"] });

      const result = await run(election_id, {
        ...ctx,
        accountability: req.accountability,
        getSchema: async () => schema,
      });
      return res.json(result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      extensionError(ctx.logger, "app.election-check.endpoint.index.makeActionHandler.failed", err);
      const status =
        typeof (err as { status?: unknown })?.status === "number" ? (err as { status: number }).status : 500;
      if (err instanceof DuplicateRecipientsError) {
        res.setHeader("Cache-Control", "private, no-store");
        return res.status(err.status).json({ error: err.message, duplicates: err.duplicates });
      }
      return res.status(status).json({ error: message });
    }
  };
}

function makeCompletionHandler(ctx: ActionContext) {
  return async (req: any, res: any) => {
    const { election_id: electionId } = req.body as { election_id?: string | number };

    if (!electionId) {
      return res.status(400).json({ error: "Missing required field: election_id" });
    }

    try {
      const schema = await ctx.getSchema();
      const electionService = new ctx.services.ItemsService("elections", {
        schema,
        accountability: req.accountability,
      });
      const election = (await electionService.readOne(electionId, {
        fields: ["id", "is_public"],
      })) as PublicElection | null;

      if (!election?.is_public) {
        return res.status(404).json({ error: "Public election not found" });
      }

      const updatedRows = await ctx
        .database("elections")
        .where({ id: electionId, is_public: true })
        .update({
          wahlcheck_completion_count: ctx.database.raw("COALESCE(??, 0) + 1", ["wahlcheck_completion_count"]),
        });

      if (updatedRows !== 1) {
        return res.status(404).json({ error: "Public election not found" });
      }

      extensionLog(ctx.logger, "info", "directus.election.completion_recorded", {
        resource: "elections",
        resourceId: electionId,
        outcome: "success",
      });
      return res.json({ success: true });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      extensionError(ctx.logger, "app.election-check.endpoint.index.makeCompletionHandler.failed", err);
      const status =
        typeof (err as { status?: unknown })?.status === "number" ? (err as { status: number }).status : 500;
      return res.status(status).json({ error: message });
    }
  };
}

async function requestReview(
  electionId: string | number,
  ctx: ActionContext & { accountability: Accountability },
): Promise<RequestReviewResult> {
  assertElectionMailEnabled(ctx.env.ELECTION_MAIL_DISABLED);
  return ctx.database.transaction(async (trx) => {
    const election = await trx("elections").where({ id: electionId }).forUpdate().first("is_public", "has_been_public");
    checkMailPublication(election, "review", false);
    return sendReviewRequest(electionId, { ...ctx, database: trx });
  });
}

async function sendReviewRequest(
  electionId: string | number,
  { accountability, services, getSchema, logger, env, database }: ActionContext & { accountability: Accountability },
): Promise<RequestReviewResult> {
  const schema = await getSchema();
  const sysAcc = { ...accountability, admin: true };
  const { ItemsService, MailService } = services;

  const electionSvc = new ItemsService("elections", { schema, accountability: sysAcc, knex: database });
  const mailSvc = new MailService({ schema, accountability: sysAcc });

  const election = (await electionSvc.readOne(electionId, {
    fields: [
      "already_generated_questions",
      "descriptor",
      "review_requested",
      "localteam.id",
      "localteam.municipality_name",
    ],
  })) as ElectionForReview | null;

  if (!election) {
    throw new ActionValidationError(`Election with ID "${electionId}" not found.`);
  }

  if (!election.already_generated_questions) {
    throw new ActionValidationError("Thesen müssen vor der Review-Anfrage generiert werden.");
  }

  if (election.review_requested) {
    return {
      success: true,
      alreadyRequested: true,
      emailSent: false,
      election_id: electionId,
      updated_data: { review_requested: true },
    };
  }

  const recipient = env.WAHLCHECK_EMAIL || "info@stadt-land-klima.de";
  const localteamName =
    typeof election.localteam === "object" && election.localteam !== null ? election.localteam.municipality_name : null;
  const electionLabel = election.descriptor || String(electionId);
  const adminUrl = env.PUBLIC_URL ? `${env.PUBLIC_URL.replace(/\/$/, "")}/admin/content/elections/${electionId}` : null;

  await electionSvc.updateOne(electionId, { review_requested: true });

  let emailSent = true;

  try {
    await mailSvc.send({
      to: recipient,
      subject: `Review der Wahlcheck-Thesen angefragt: ${electionLabel}`,
      text: [
        "Ein Lokalteam hat Review für die Wahlcheck-Thesen angefragt.",
        "",
        `Wahl: ${electionLabel}`,
        `Lokalteam: ${localteamName ?? "unbekannt"}`,
        `Election ID: ${electionId}`,
        adminUrl ? `Directus: ${adminUrl}` : null,
      ]
        .filter(Boolean)
        .join("\n"),
    });
    extensionLog(logger, "info", "directus.election.review_mail_sent", {
      resource: "elections",
      resourceId: electionId,
      outcome: "success",
    });
  } catch (err) {
    if (env.SLK_ENV === "development") {
      emailSent = false;
      extensionLog(logger, "warn", "app.election-check.endpoint.index.requestReview.degraded");
    } else {
      throw err;
    }
  }

  const updatedElection = (await electionSvc.readOne(electionId, {
    fields: ["review_requested"],
  })) as Record<string, unknown>;

  return {
    success: true,
    alreadyRequested: false,
    emailSent,
    election_id: electionId,
    updated_data: updatedElection,
  };
}

// ---------------------------------------------------------------------------
// Extension definition
// ---------------------------------------------------------------------------

export default {
  id: "election-actions",
  handler: (router: Router, ctx: ActionContext) => {
    router.post(
      "/generate",
      makeActionHandler(
        "generate",
        (election_id, { accountability, services, getSchema, logger }) =>
          generateQuestions.handler({ election_id }, { logger, accountability, services, getSchema, data: {} }),
        ctx,
      ),
    );

    router.post(
      "/send-mails",
      makeActionHandler(
        "send-mails",
        (election_id, { accountability, services, getSchema, logger, env, database }) =>
          sendCandidateMails.handler(
            { election_id },
            { logger, accountability, services, getSchema, env, database, data: {} },
          ),
        ctx,
      ),
    );

    router.post(
      "/send-reminders",
      makeActionHandler(
        "send-reminders",
        (election_id, { accountability, services, getSchema, logger, env, database }) =>
          sendCandidateMails.handler(
            { election_id, mail_type: "reminder" },
            { logger, accountability, services, getSchema, env, database, data: {} },
          ),
        ctx,
      ),
    );

    router.post(
      "/send-thank-you-mails",
      makeActionHandler(
        "send-thank-you-mails",
        (election_id, { accountability, services, getSchema, logger, env, database }) =>
          sendCandidateMails.handler(
            { election_id, mail_type: "thank_you" },
            { logger, accountability, services, getSchema, env, database, data: {} },
          ),
        ctx,
      ),
    );

    router.post(
      "/test-mail",
      makeActionHandler(
        "test-mail",
        (election_id, { accountability, services, getSchema, logger, env, database }) =>
          sendCandidateMails.handler(
            { election_id, test_mode: true },
            { logger, accountability, services, getSchema, env, database, data: {} },
          ),
        ctx,
      ),
    );

    router.post("/request-review", makeActionHandler("request-review", requestReview, ctx));

    router.post("/complete", makeCompletionHandler(ctx));
  },
};
