import { isDeepStrictEqual } from "node:util";
import {
  isRecord,
  parseAuthentikMailGroups,
  readAuthentikMailGroup,
  serviceOrigin,
  type AuthentikMailGroup,
} from "../../src/frontend/server/utils/authentikMail.ts";

const authentikMarker = "SLK Authentik group ";
export const localteamMailMarker = "SLK localteam ";
export const mailId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const methods = ["x:Domain/get", "x:MailingList/get", "x:MailingList/set"] as const;
type Method = (typeof methods)[number];
type ForwardingList = Pick<AuthentikMailGroup, "id" | "address" | "aliases" | "recipients"> & { key: string };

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

function validateForwarding(groups: ForwardingList[], existing: ForwardingList[] = []) {
  const owners = new Map<string, ForwardingList>();
  for (const group of groups) {
    if (group.recipients.length === 0) throw new Error(`Authentik group ${group.id} needs at least one mail recipient`);
    for (const address of [group.address, ...group.aliases]) {
      if (owners.has(address)) throw new Error("Duplicate primary or alias address in forwarding lists");
      owners.set(address, group);
    }
  }
  for (const list of existing) {
    for (const address of [list.address, ...list.aliases]) owners.set(address, list);
  }
  const checking = new Set<ForwardingList>();
  const checked = new Set<ForwardingList>();
  const visit = (group: ForwardingList) => {
    if (checking.has(group)) throw new Error("Forwarding loop in mailing lists");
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
  if (!authentik || !authentikToken) throw new Error("Set the Authentik mail-sync origin and token");
  const groups = await Promise.all(
    [...groupsByKey].map(async ([key, id]) => ({
      key,
      ...(await readAuthentikMailGroup(authentik, authentikToken, id)),
    })),
  );
  const result = await reconcileMailLists(action, groups, authentikMarker, env);
  return result.map(({ key, change }) => ({ group: key, change }));
}

export async function reconcileMailLists(
  action: "plan" | "apply",
  groups: ForwardingList[],
  marker: string,
  env: NodeJS.ProcessEnv,
  localteams?: { domain: string; canRetire: (id: string) => Promise<boolean> },
) {
  const stalwart = env.SLK_STALWART_URL;
  const stalwartToken = env.SLK_STALWART_TOKEN;
  if (!stalwart || !stalwartToken) throw new Error("Set the Stalwart mail-sync origin and token");
  const url = new URL("/jmap/", serviceOrigin(stalwart));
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
  const localteamDomain = localteams && domainIds.get(localteams.domain);
  if (localteams && !localteamDomain) throw new Error("The localteam mail domain must be enabled in Stalwart");
  const managedLists = localteamDomain ? lists.filter(({ domainId }) => domainId === localteamDomain) : lists;
  const localAddress = (address: string) => {
    const [name, domain] = address.split("@");
    const domainId = domain && domainIds.get(domain);
    if (!name || !domainId) throw new Error("Each primary and alias address must use an enabled Stalwart domain");
    return { name, domainId };
  };

  const create = new Map<string, unknown>();
  const update = new Map<string, unknown>();
  const activeDescriptions = new Set(groups.map(({ id }) => marker + id));
  const retired = localteams
    ? managedLists.filter((list): list is InventoryRow & { description: string } => {
        const { description } = list;
        return (
          typeof description === "string" &&
          description.startsWith(marker) &&
          mailId.test(description.slice(marker.length)) &&
          !activeDescriptions.has(description)
        );
      })
    : [];
  if (localteams) {
    // Recheck missing IDs individually before planning deletions from a paginated snapshot.
    for (const { description } of retired) {
      if (!(await localteams.canRetire(description.slice(marker.length))))
        throw new Error("A localteam changed during the mail inventory. Run the plan again.");
    }
  }
  const retiredIds = retired.map(({ id }) => id);
  const replacedIds = new Set(retiredIds);
  const existingOwners = new Map<string, string>();
  const addressKey = (address: { name: string; domainId: string }) =>
    `${address.name.toLowerCase()}@${address.domainId}`;
  for (const list of lists) {
    if (replacedIds.has(list.id)) continue;
    if (typeof list.domainId !== "string") throw new Error("Invalid Stalwart list domain");
    for (const address of [{ name: list.name, domainId: list.domainId, enable: true }, ...listAliases(list.aliases)]) {
      if (address.enable) existingOwners.set(addressKey(address), list.id);
    }
  }
  const planned: { key: string; change: "create" | "update" | "unchanged" | "retire" }[] = retired.map(({ name }) => ({
    key: name,
    change: "retire",
  }));
  for (const [index, group] of groups.entries()) {
    const { key } = group;
    const description = marker + group.id;
    const matches = managedLists.filter((list) => list.description === description);
    if (matches.length > 1) throw new Error(`Multiple managed Stalwart lists for ${key}`);
    const existing = matches[0];
    if (existing) replacedIds.add(existing.id);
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
      planned.push({ key, change: "create" });
    } else if (
      existing.name !== primary.name ||
      existing.domainId !== primary.domainId ||
      !isDeepStrictEqual(listAliases(existing.aliases), aliases) ||
      !isDeepStrictEqual(existing.recipients, desired.recipients)
    ) {
      update.set(existing.id, desired);
      planned.push({ key, change: "update" });
    } else {
      planned.push({ key, change: "unchanged" });
    }
  }
  if (localteams) {
    const domainNames = new Map(domains.map(({ id, name }) => [id, name]));
    const address = ({ name, domainId }: { name: string; domainId: string }) =>
      `${name}@${domainNames.get(domainId) ?? ""}`.toLowerCase();
    const remaining = lists.flatMap((list) => {
      if (replacedIds.has(list.id) || typeof list.domainId !== "string") return [];
      return [
        {
          id: list.id,
          key: list.id,
          address: address({ name: list.name, domainId: list.domainId }),
          aliases: listAliases(list.aliases)
            .filter(({ enable }) => enable)
            .map(address),
          recipients: isRecord(list.recipients) ? Object.keys(list.recipients) : [],
        },
      ];
    });
    validateForwarding(groups, remaining);
  }
  if (action === "apply" && retiredIds.length) {
    const { destroyed } = await stalwartRequest(url, stalwartToken, "x:MailingList/set", { destroy: retiredIds });
    if (!Array.isArray(destroyed) || !retiredIds.every((id) => destroyed.includes(id)))
      throw new Error("Stalwart rejected one or more list retirements. Run the plan again to see what remains.");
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
