import { mailId, parseMailAddress, type ForwardingList } from "../../../../frontend/shared/stalwartMailingLists.ts";

/** Address slugs: lowercase DNS-label shape, as validated on `localteams.slug`. */
export const mailboxSlug = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
/** Team states that keep a forwarding list; any other state (archived, null, deleted) retires it. */
export const listStates = new Set(["draft", "published"]);

export type TeamRow = {
  id: unknown;
  slug: unknown;
  status: unknown;
  previous_slugs: unknown;
  admin_email: unknown;
  admin_status: unknown;
};
export type MemberRow = { localteam_id: unknown; email: unknown };

export function normalizeSlug(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  return value.trim().toLowerCase();
}

export function previousSlugs(value: unknown): string[] {
  let parsed = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  return [
    ...new Set(parsed.map(normalizeSlug).filter((slug): slug is string => slug !== null && mailboxSlug.test(slug))),
  ];
}

function recipient(value: unknown): string | null {
  try {
    return parseMailAddress(value).toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Builds the desired Stalwart lists from one database snapshot. The active admin
 * always receives the mail; active members receive it after opting in.
 */
export function buildLocalteamLists(teams: TeamRow[], members: MemberRow[], domain: string) {
  const optedIn = new Map<string, string[]>();
  for (const member of members) {
    const address = recipient(member.email);
    if (typeof member.localteam_id !== "string" || !address) continue;
    optedIn.set(member.localteam_id, [...(optedIn.get(member.localteam_id) ?? []), address]);
  }

  const lists: ForwardingList[] = [];
  const unavailable: { id: string; key: string }[] = [];
  for (const team of teams) {
    if (typeof team.id !== "string" || !mailId.test(team.id)) throw new Error("Invalid localteam record");
    if (typeof team.status !== "string" || !listStates.has(team.status)) continue;
    const slug = normalizeSlug(team.slug);
    const key = slug && mailboxSlug.test(slug) ? slug : `localteam-${team.id}`;
    const admin = team.admin_status === "active" ? recipient(team.admin_email) : null;
    const recipients = [...new Set([...(admin ? [admin] : []), ...(optedIn.get(team.id) ?? [])])].sort();
    if (!recipients.length) {
      unavailable.push({ id: team.id, key });
      continue;
    }
    lists.push({
      id: team.id,
      key,
      address: `${key}@${domain}`,
      aliases: previousSlugs(team.previous_slugs)
        .filter((previous) => previous !== key)
        .sort()
        .map((previous) => `${previous}@${domain}`),
      recipients,
    });
  }
  return { lists, unavailable };
}

/**
 * Runs at most one sync at a time. Requests during a run cause exactly one
 * follow-up run, so a burst of saves ends in one reconcile of the final state.
 */
export function createSyncRunner(run: () => Promise<void>, onError: (error: unknown) => void) {
  let running: Promise<void> | null = null;
  let dirty = false;
  const loop = async () => {
    do {
      dirty = false;
      try {
        await run();
      } catch (error) {
        onError(error);
      }
    } while (dirty);
    running = null;
  };
  return {
    request(): Promise<void> {
      if (running) {
        dirty = true;
        return running;
      }
      running = loop();
      return running;
    },
  };
}

export type MailSyncMode = "off" | "plan" | "apply";
/** Why a requested `apply` was reduced to read-only `plan`. */
export type MailSyncGuard = "production-domain" | "test-recipient-missing";

export const PRODUCTION_MAIL_DOMAIN = "stadt-land-klima.de";
const PRODUCTION_HOSTS = new Set(["stadt-land-klima.de", "www.stadt-land-klima.de"]);

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Production images also run on staging with restored production data. Only the
 * real production deployment, identified by profile, host target and public
 * origin, counts as production; anything absent or unknown fails closed.
 */
export function isRealProduction(env: Record<string, unknown>): boolean {
  if (text(env.SLK_ENV) !== "production" || text(env.SLK_DEPLOYMENT_TARGET) !== "production") return false;
  try {
    const url = new URL(text(env.PUBLIC_URL));
    return (
      url.protocol === "https:" && !url.username && !url.password && !url.port && PRODUCTION_HOSTS.has(url.hostname)
    );
  } catch {
    return false;
  }
}

/**
 * Resolves the effective sync mode. Outside real production the sync never writes
 * the production domain, and it writes other domains only with a test inbox that
 * replaces every recipient, so restored member addresses never receive mail.
 */
export function mailSyncConfig(env: Record<string, unknown>) {
  const raw = text(env.SLK_LOCALTEAM_MAIL_SYNC).toLowerCase();
  const requested: MailSyncMode = raw === "plan" || raw === "apply" ? raw : "off";
  const origin = text(env.SLK_STALWART_URL);
  const token = text(env.SLK_STALWART_TOKEN);
  const domain = (text(env.SLK_LOCALTEAM_MAIL_DOMAIN) || PRODUCTION_MAIL_DOMAIN).toLowerCase();
  const production = isRealProduction(env);
  const base = { origin, token, domain, production, testRecipient: null as string | null };
  if (requested === "off") return { ...base, mode: requested, guard: null as MailSyncGuard | null };
  if (!origin || !token) throw new Error("Set SLK_STALWART_URL and SLK_STALWART_TOKEN for localteam mail sync");
  parseMailAddress(`localteam@${domain}`);

  const inbox = text(env.SLK_LOCALTEAM_MAIL_TEST_RECIPIENT);
  if (production) {
    if (inbox) throw new Error("Production must not redirect localteam mail to a test inbox");
    return { ...base, mode: requested, guard: null as MailSyncGuard | null };
  }
  const testRecipient = inbox ? parseMailAddress(inbox).toLowerCase() : null;
  let guard: MailSyncGuard | null = null;
  if (requested === "apply" && domain === PRODUCTION_MAIL_DOMAIN) guard = "production-domain";
  else if (requested === "apply" && !testRecipient) guard = "test-recipient-missing";
  return { ...base, testRecipient, mode: guard ? ("plan" as const) : requested, guard };
}

/** Sends every list to the test inbox while keeping which lists exist unchanged. */
export function redirectRecipients(lists: ForwardingList[], testRecipient: string | null): ForwardingList[] {
  return testRecipient ? lists.map((list) => ({ ...list, recipients: [testRecipient] })) : lists;
}
