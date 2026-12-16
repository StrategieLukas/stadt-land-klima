import { createError } from "@directus/errors";
import type { ApiExtensionContext, RegisterFunctions } from "@directus/types";
import { extensionError, extensionLog } from "../../shared/securityLogger.ts";
import {
  isRecord,
  localteamMailMarker,
  reconcileMailLists,
  type MailListResult,
} from "../../../../frontend/shared/stalwartMailingLists.ts";
import {
  buildLocalteamLists,
  createSyncRunner,
  mailboxSlug,
  mailSyncConfig,
  normalizeSlug,
  previousSlugs,
  redirectRecipients,
  type MemberRow,
  type TeamRow,
} from "./localteamLists.ts";

type Database = ApiExtensionContext["database"];
export type HookRegistrar = Pick<RegisterFunctions, "filter" | "action" | "schedule">;
export type HookContext = { database: Database; env: Record<string, unknown>; logger: unknown };

export const DAILY_REPAIR = "0 3 * * *";
const LOCALTEAMS = "localteams";
const MEMBERS = "junction_directus_users_localteams";
const TEAM_FIELDS = ["status", "slug", "admin_id"];
const USER_FIELDS = ["email", "status", "role", "localteams"];

/** Rejected slug edits reach the editor as a validation error instead of a server error. */
export const SlugReservedError = createError(
  "LOCALTEAM_SLUG_RESERVED",
  "This email address slug is already used by a local team. Change one team's slug at a time.",
  400,
);

async function readSnapshot(database: Database) {
  const teams: TeamRow[] = await database(`${LOCALTEAMS} as team`)
    .leftJoin("directus_users as admin", "admin.id", "team.admin_id")
    .select(
      "team.id",
      "team.slug",
      "team.status",
      "team.previous_slugs",
      "admin.email as admin_email",
      "admin.status as admin_status",
    )
    .orderBy("team.id");
  const members: MemberRow[] = await database(`${MEMBERS} as membership`)
    .join("directus_users as member", "member.id", "membership.directus_users_id")
    .where("membership.receive_mail", true)
    .where("member.status", "active")
    .whereNotNull("membership.localteam_id")
    .select("membership.localteam_id", "member.email");
  return { teams, members };
}

async function assertSlugAvailable(database: Database, slug: string, ownId?: string | number) {
  const rows: { id: unknown; slug: unknown; previous_slugs: unknown }[] = await database(LOCALTEAMS).select(
    "id",
    "slug",
    "previous_slugs",
  );
  for (const row of rows) {
    if (ownId !== undefined && String(row.id) === String(ownId)) continue;
    if (normalizeSlug(row.slug) === slug || previousSlugs(row.previous_slugs).includes(slug))
      throw new SlugReservedError();
  }
}

function logResults(logger: unknown, mode: "plan" | "apply", results: MailListResult[]) {
  for (const { id, change } of results) {
    if (change === "unchanged") continue;
    extensionLog(logger, change === "conflict" ? "warn" : "info", `app.localteam-mail-sync.${change}`, {
      resource: LOCALTEAMS,
      resourceId: id,
      outcome: change === "conflict" ? "rejected" : mode === "plan" ? "attempt" : "success",
    });
  }
}

export function registerLocalteamMailSync({ filter, action, schedule }: HookRegistrar, context: HookContext) {
  const { database, logger } = context;

  // Keep every former address as an alias, and never hand a former address to another team.
  filter(`${LOCALTEAMS}.items.create`, async (payload) => {
    const slug = isRecord(payload) ? normalizeSlug(payload.slug) : null;
    if (slug) await assertSlugAvailable(database, slug);
    return payload;
  });
  filter(`${LOCALTEAMS}.items.update`, async (payload, meta) => {
    if (!isRecord(payload) || !("slug" in payload)) return payload;
    const keys: unknown[] = Array.isArray(meta.keys) ? meta.keys : [];
    if (keys.length !== 1) throw new SlugReservedError();
    const slug = normalizeSlug(payload.slug);
    if (slug && !mailboxSlug.test(slug)) return payload; // Field validation reports the format error.
    const id = keys[0];
    if (typeof id !== "string" && typeof id !== "number") throw new SlugReservedError();
    if (slug) await assertSlugAvailable(database, slug, id);
    const current: { slug: unknown; previous_slugs: unknown } | undefined = await database(LOCALTEAMS)
      .where({ id })
      .first("slug", "previous_slugs");
    if (!current) return payload;
    const history = previousSlugs(current.previous_slugs);
    const old = normalizeSlug(current.slug);
    if (old && old !== slug && mailboxSlug.test(old) && !history.includes(old)) history.push(old);
    return { ...payload, slug, previous_slugs: history.filter((previous) => previous !== slug) };
  });

  let config: ReturnType<typeof mailSyncConfig>;
  try {
    config = mailSyncConfig(context.env);
  } catch (error) {
    extensionError(logger, "app.localteam-mail-sync.configuration.failed", error);
    return;
  }
  if (config.mode === "off") {
    extensionLog(logger, "info", "app.localteam-mail-sync.disabled");
    return;
  }
  const { mode, origin, token, domain, testRecipient } = config;
  if (config.guard) extensionLog(logger, "warn", `app.localteam-mail-sync.guarded.${config.guard}`);
  if (testRecipient) extensionLog(logger, "info", "app.localteam-mail-sync.test-inbox");

  const runner = createSyncRunner(
    async () => {
      const { teams, members } = await readSnapshot(database);
      const { lists, unavailable } = buildLocalteamLists(teams, members, domain);
      const desired = redirectRecipients(lists, testRecipient);
      const results = await reconcileMailLists(mode, desired, localteamMailMarker, { origin, token }, { domain });
      for (const { id } of unavailable)
        extensionLog(logger, "warn", "app.localteam-mail-sync.unavailable", { resource: LOCALTEAMS, resourceId: id });
      logResults(logger, mode, results);
      extensionLog(logger, "info", "app.localteam-mail-sync.completed", {
        count: results.filter(({ change }) => change !== "unchanged").length,
        outcome: mode === "plan" ? "attempt" : "success",
      });
    },
    (error) => extensionError(logger, "app.localteam-mail-sync.failed", error),
  );
  const touches = (fields: string[]) => (meta: Record<string, unknown>) => {
    const { payload } = meta;
    if (isRecord(payload) && !fields.some((field) => field in payload)) return;
    void runner.request();
  };
  const always = () => void runner.request();

  action(`${LOCALTEAMS}.items.create`, always);
  action(`${LOCALTEAMS}.items.update`, touches(TEAM_FIELDS));
  action(`${LOCALTEAMS}.items.delete`, always);
  action(`${MEMBERS}.items.create`, always);
  action(`${MEMBERS}.items.update`, always);
  action(`${MEMBERS}.items.delete`, always);
  action("users.create", always);
  action("users.update", touches(USER_FIELDS));
  action("users.delete", always);
  schedule(DAILY_REPAIR, () => runner.request());
  return runner;
}
