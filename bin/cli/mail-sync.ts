import { isDeepStrictEqual } from "node:util";
import {
  isRecord,
  parseAuthentikMailGroups,
  readAuthentikMailGroup,
  serviceOrigin,
  type AuthentikMailGroup,
} from "../../src/frontend/server/utils/authentikMail.ts";

const marker = "SLK Authentik group ";
const methods = ["x:Domain/get", "x:MailingList/get", "x:MailingList/set"] as const;
type Method = (typeof methods)[number];

async function stalwartRequest(url: URL, token: string, method: Method, args: Record<string, unknown>) {
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      using: ["urn:ietf:params:jmap:core", "urn:stalwart:jmap"],
      methodCalls: [[method, args, "sync"]],
    }),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Stalwart ${method} failed with HTTP ${response.status}`);
  const data: unknown = await response.json();
  const result = isRecord(data) && Array.isArray(data.methodResponses) ? data.methodResponses[0] : undefined;
  if (!Array.isArray(result) || result[0] !== method || !isRecord(result[1]) || result[2] !== "sync")
    throw new Error(`Stalwart rejected ${method} or returned an invalid response`);
  return result[1];
}

type InventoryRow = Record<string, unknown> & { id: string; name: string };

function readInventory(result: Record<string, unknown>): InventoryRow[] {
  if (
    !Array.isArray(result.list) ||
    !result.list.every(isRecord) ||
    !Array.isArray(result.notFound) ||
    result.notFound.length
  )
    throw new Error("Stalwart returned an incomplete inventory");
  const rows = result.list;
  return rows.map((row) => {
    if (typeof row.id !== "string" || !row.id || typeof row.name !== "string" || !row.name)
      throw new Error("Invalid Stalwart inventory record");
    return { ...row, id: row.id, name: row.name };
  });
}

function listAliases(value: unknown) {
  if (value == null) return [];
  if (!isRecord(value)) throw new Error("Invalid Stalwart alias inventory");
  return Object.values(value).map((alias) => {
    if (!isRecord(alias) || typeof alias.name !== "string" || typeof alias.domainId !== "string")
      throw new Error("Invalid Stalwart alias record");
    return { name: alias.name, domainId: alias.domainId, enable: alias.enable !== false };
  });
}

function validateForwarding(groups: AuthentikMailGroup[]) {
  const owners = new Map<string, AuthentikMailGroup>();
  for (const group of groups) {
    if (group.recipients.length === 0) throw new Error(`Authentik group ${group.id} needs at least one mail recipient`);
    for (const address of [group.address, ...group.aliases]) {
      if (owners.has(address)) throw new Error("Duplicate primary or alias address in Authentik mail groups");
      owners.set(address, group);
    }
  }
  const checking = new Set<AuthentikMailGroup>();
  const checked = new Set<AuthentikMailGroup>();
  const visit = (group: AuthentikMailGroup) => {
    if (checking.has(group)) throw new Error("Forwarding loop in Authentik mail groups");
    if (checked.has(group)) return;
    checking.add(group);
    for (const recipient of group.recipients) {
      const target = owners.get(recipient.toLowerCase());
      if (target) visit(target);
    }
    checking.delete(group);
    checked.add(group);
  };
  groups.forEach(visit);
}

export async function syncGroupMail(action: "plan" | "apply", env = process.env) {
  const groupsByKey = parseAuthentikMailGroups(env.NUXT_AUTHENTIK_MAIL_GROUPS ?? "");
  if (!groupsByKey.size) throw new Error("Set NUXT_AUTHENTIK_MAIL_GROUPS to the departments and projects to sync");
  const authentik = env.NUXT_AUTHENTIK_URL;
  const authentikToken = env.NUXT_AUTHENTIK_TOKEN;
  const stalwart = env.SLK_STALWART_URL;
  const stalwartToken = env.SLK_STALWART_TOKEN;
  if (!authentik || !authentikToken || !stalwart || !stalwartToken)
    throw new Error("Set both service origins and their mail-sync tokens");

  const url = new URL("/jmap/", serviceOrigin(stalwart));
  const groups = await Promise.all(
    [...groupsByKey].map(async ([key, id]) => ({
      key,
      ...(await readAuthentikMailGroup(authentik, authentikToken, id)),
    })),
  );
  validateForwarding(groups);

  const [domainInventory, listInventory] = await Promise.all([
    stalwartRequest(url, stalwartToken, "x:Domain/get", { ids: null, properties: ["id", "name", "enable"] }),
    stalwartRequest(url, stalwartToken, "x:MailingList/get", {
      ids: null,
      properties: ["id", "name", "description", "domainId", "aliases", "recipients"],
    }),
  ]);
  const domains = readInventory(domainInventory);
  const lists = readInventory(listInventory);
  const domainIds = new Map(
    domains.filter((domain) => domain.enable !== false).map((domain) => [domain.name, domain.id]),
  );
  const localAddress = (address: string) => {
    const [name, domain] = address.split("@");
    const domainId = domain && domainIds.get(domain);
    if (!name || !domainId) throw new Error("Each primary and alias address must use an enabled Stalwart domain");
    return { name, domainId };
  };

  const create = new Map<string, unknown>();
  const update = new Map<string, unknown>();
  const existingOwners = new Map<string, string>();
  const addressKey = (address: { name: string; domainId: string }) =>
    `${address.name.toLowerCase()}@${address.domainId}`;
  for (const list of lists) {
    if (typeof list.domainId !== "string") throw new Error("Invalid Stalwart list domain");
    for (const address of [{ name: list.name, domainId: list.domainId, enable: true }, ...listAliases(list.aliases)]) {
      if (address.enable) existingOwners.set(addressKey(address), list.id);
    }
  }
  const planned: { group: string; change: "create" | "update" | "unchanged" }[] = [];
  for (const [index, group] of groups.entries()) {
    const { key } = group;
    const description = marker + group.id;
    const matches = lists.filter((list) => list.description === description);
    if (matches.length > 1) throw new Error(`Multiple managed Stalwart lists for ${key}`);
    const existing = matches[0];
    const primary = localAddress(group.address);
    const aliases = group.aliases.map((address) => ({ ...localAddress(address), enable: true }));
    for (const address of [primary, ...aliases]) {
      const owner = existingOwners.get(addressKey(address));
      if (owner && owner !== existing?.id) throw new Error(`Stalwart address conflict for ${key}`);
    }
    const desired = {
      ...primary,
      description,
      aliases: Object.fromEntries(aliases.map((alias, position) => [position, alias])),
      recipients: Object.fromEntries(group.recipients.map((recipient) => [recipient, true])),
    };
    if (!existing) {
      create.set(`list${index}`, desired);
      planned.push({ group: key, change: "create" });
    } else if (
      existing.name !== primary.name ||
      existing.domainId !== primary.domainId ||
      !isDeepStrictEqual(listAliases(existing.aliases), aliases) ||
      !isDeepStrictEqual(existing.recipients, desired.recipients)
    ) {
      update.set(existing.id, desired);
      planned.push({ group: key, change: "update" });
    } else {
      planned.push({ group: key, change: "unchanged" });
    }
  }
  if (action === "apply" && (create.size || update.size)) {
    const result = await stalwartRequest(url, stalwartToken, "x:MailingList/set", {
      create: Object.fromEntries(create),
      update: Object.fromEntries(update),
    });
    const acknowledged = (field: string, changes: Map<string, unknown>) => {
      const values = result[field];
      return !changes.size || (isRecord(values) && [...changes.keys()].every((id) => Object.hasOwn(values, id)));
    };
    if (!acknowledged("created", create) || !acknowledged("updated", update))
      throw new Error("Stalwart rejected one or more list changes. Run the plan again to see what remains.");
  }
  return planned;
}
