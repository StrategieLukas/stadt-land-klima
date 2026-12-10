import { isRecord, parseMailAddress, serviceOrigin } from "../../src/frontend/server/utils/authentikMail.ts";
import { localteamMailMarker, mailId, reconcileMailLists } from "./mail-sync.ts";

const mailboxSlug = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const pageSize = 100;

async function readLocalteamForwarding(origin: string, token: string, domain: string, teamId?: string) {
  const url = new URL("/items/localteams", serviceOrigin(origin));
  url.searchParams.set("fields", "id,slug,admin_id.email,admin_id.status");
  url.searchParams.set("filter[status][_in]", "draft,published");
  if (teamId) url.searchParams.set("filter[id][_eq]", teamId);
  url.searchParams.set("sort", "id");
  url.searchParams.set("limit", String(pageSize));

  const lists: { id: string; key: string; address: string; aliases: string[]; recipients: string[] }[] = [];
  const unavailable: { key: string; change: "unavailable" }[] = [];
  let lastId = "";
  for (let offset = 0; ;) {
    url.searchParams.set("offset", String(offset));
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Directus localteam mail inventory failed with HTTP ${response.status}`);
    const result: unknown = await response.json();
    if (!isRecord(result) || !Array.isArray(result.data) || result.data.length > pageSize)
      throw new Error("Invalid Directus localteam mail inventory");
    if (!result.data.length) return { lists, unavailable };

    for (const row of result.data) {
      if (
        !isRecord(row) ||
        typeof row.id !== "string" ||
        !mailId.test(row.id) ||
        row.id <= lastId ||
        (teamId !== undefined && teamId !== row.id) ||
        (row.slug !== null && typeof row.slug !== "string") ||
        (row.admin_id !== null && !isRecord(row.admin_id))
      )
        throw new Error("Invalid Directus localteam mail record");
      lastId = row.id;
      const slug = typeof row.slug === "string" ? row.slug.toLowerCase() : "";
      const key = mailboxSlug.test(slug) ? slug : `localteam-${row.id}`;
      const email = row.admin_id?.email;
      const status = row.admin_id?.status;
      if (row.admin_id && (typeof status !== "string" || (email !== null && typeof email !== "string")))
        throw new Error("Invalid Directus localteam admin record");
      if (status !== "active") {
        unavailable.push({ key, change: "unavailable" });
        continue;
      }
      try {
        lists.push({
          id: row.id,
          key,
          address: `${key}@${domain}`,
          aliases: [],
          recipients: [parseMailAddress(email)],
        });
      } catch {
        unavailable.push({ key, change: "unavailable" });
      }
    }
    if (teamId) return { lists, unavailable };
    offset += result.data.length;
  }
}

export async function syncLocalteamMail(action: "plan" | "apply", env = process.env) {
  const origin = env.SLK_LOCALTEAM_DIRECTUS_URL;
  const token = env.SLK_LOCALTEAM_DIRECTUS_TOKEN;
  if (!origin || !token) throw new Error("Set the Directus origin and private localteam mail-sync token");
  const domain = (env.SLK_LOCALTEAM_MAIL_DOMAIN ?? "stadt-land-klima.de").toLowerCase();
  parseMailAddress(`localteam@${domain}`);
  const { lists, unavailable } = await readLocalteamForwarding(origin, token, domain);
  const canRetire = async (id: string) => {
    const confirmed = await readLocalteamForwarding(origin, token, domain, id);
    return confirmed.lists.length === 0;
  };
  return [
    ...(await reconcileMailLists(action, lists, localteamMailMarker, env, { domain, canRetire })),
    ...unavailable,
  ];
}
