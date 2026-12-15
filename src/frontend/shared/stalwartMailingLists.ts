import { isDeepStrictEqual } from "node:util";

/**
 * Server-only Stalwart mailing-list reconciliation shared by the operator CLI
 * (Authentik group lists) and the CMS localteam hook. Never import it into
 * browser code: callers pass the private Stalwart API key.
 */

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseMailAddress(value: unknown): string {
  if (
    typeof value !== "string" ||
    value !== value.trim() ||
    value.length > 254 ||
    !/^[a-z0-9_%+!-]+(?:\.[a-z0-9_%+!-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(value)
  )
    throw new Error("Invalid mail address");
  return value;
}

export function serviceOrigin(input: string): URL {
  const url = new URL(input);
  if (
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new Error("Use the HTTPS service origin");
  return url;
}

export const mailId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export const authentikMailMarker = "SLK Authentik group ";
export const localteamMailMarker = "SLK localteam ";

/** A desired list: `id` names the source record, `key` is the operator-facing label. */
export type ForwardingList = { id: string; key: string; address: string; aliases: string[]; recipients: string[] };
export type MailListChange = "create" | "update" | "unchanged" | "retire" | "conflict";
export type MailListResult = { id: string; key: string; change: MailListChange };
export type StalwartAccess = { origin: string; token: string };

type Method = "x:Domain/get" | "x:MailingList/get" | "x:MailingList/set";
type InventoryRow = Record<string, unknown> & { id: string; name: string };
type LocalAddress = { name: string; domainId: string };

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
  const responses: unknown = isRecord(data) ? data.methodResponses : undefined;
  const result: unknown = Array.isArray(responses) ? (responses as unknown[])[0] : undefined;
  if (!Array.isArray(result) || result[0] !== method || !isRecord(result[1]) || result[2] !== "sync")
    throw new Error(`Stalwart rejected ${method} or returned an invalid response`);
  return result[1];
}

function readInventory(result: Record<string, unknown>): InventoryRow[] {
  if (
    !Array.isArray(result.list) ||
    !result.list.every(isRecord) ||
    !Array.isArray(result.notFound) ||
    result.notFound.length
  )
    throw new Error("Stalwart returned an incomplete inventory");
  return result.list.map((row) => {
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

/** Returns the lists that forward back into themselves through other local lists. */
function forwardingLoops(lists: ForwardingList[], existing: ForwardingList[]) {
  const owners = new Map<string, ForwardingList>();
  for (const list of [...existing, ...lists]) {
    for (const address of [list.address, ...list.aliases]) owners.set(address.toLowerCase(), list);
  }
  const looping = new Set<ForwardingList>();
  for (const start of lists) {
    const seen = new Set<ForwardingList>();
    const pending = [...start.recipients];
    while (pending.length) {
      const target = owners.get(pending.pop()!.toLowerCase());
      if (!target) continue;
      if (target === start) {
        looping.add(start);
        break;
      }
      if (seen.has(target)) continue;
      seen.add(target);
      pending.push(...target.recipients);
    }
  }
  return looping;
}

/**
 * Reconciles Stalwart mailing lists tagged `marker + list.id` with the desired lists.
 *
 * Without `scope` (Authentik groups) any conflict aborts the run. With `scope`
 * (localteams) the sync owns every tagged list on that domain: lists missing from
 * `lists` are retired, and a conflicting list is reported without blocking others.
 */
export async function reconcileMailLists(
  action: "plan" | "apply",
  lists: ForwardingList[],
  marker: string,
  stalwart: StalwartAccess,
  scope?: { domain: string },
): Promise<MailListResult[]> {
  if (!stalwart.origin || !stalwart.token) throw new Error("Set the Stalwart mail-sync origin and token");
  const url = new URL("/jmap/", serviceOrigin(stalwart.origin));
  const conflicts = new Set<ForwardingList>();
  const conflict = (list: ForwardingList, message: string) => {
    if (!scope) throw new Error(message);
    conflicts.add(list);
  };

  for (const list of lists) {
    if (!mailId.test(list.id)) throw new Error("Invalid mailing list source identifier");
    if (list.recipients.length === 0) throw new Error(`Mailing list ${list.key} needs at least one mail recipient`);
  }
  const desiredOwners = new Map<string, ForwardingList>();
  for (const list of lists) {
    for (const address of [list.address, ...list.aliases]) {
      const other = desiredOwners.get(address);
      if (other) {
        conflict(list, "Duplicate primary or alias address in forwarding lists");
        conflicts.add(other);
      }
      desiredOwners.set(address, list);
    }
  }
  if (!scope && forwardingLoops(lists, []).size) throw new Error("Forwarding loop in mailing lists");

  const [domainInventory, listInventory] = await Promise.all([
    stalwartRequest(url, stalwart.token, "x:Domain/get", { ids: null, properties: ["id", "name", "enable"] }),
    stalwartRequest(url, stalwart.token, "x:MailingList/get", {
      ids: null,
      properties: ["id", "name", "description", "domainId", "aliases", "recipients"],
    }),
  ]);
  const domains = readInventory(domainInventory);
  const inventory = readInventory(listInventory);
  const domainIds = new Map(
    domains.filter((domain) => domain.enable !== false).map((domain) => [domain.name, domain.id]),
  );
  const domainNames = new Map(domains.map(({ id, name }) => [id, name]));
  const scopeDomainId = scope && domainIds.get(scope.domain);
  if (scope && !scopeDomainId) throw new Error("The localteam mail domain must be enabled in Stalwart");
  for (const list of inventory) {
    if (typeof list.domainId !== "string") throw new Error("Invalid Stalwart list domain");
  }
  const sourceId = (description: unknown) =>
    typeof description === "string" && description.startsWith(marker) && mailId.test(description.slice(marker.length))
      ? description.slice(marker.length)
      : undefined;
  const managed = scope ? inventory.filter(({ domainId }) => domainId === scopeDomainId) : inventory;

  const existingFor = new Map<ForwardingList, InventoryRow>();
  for (const list of lists) {
    const matches = managed.filter(({ description }) => description === marker + list.id);
    if (matches.length > 1) conflict(list, `Multiple managed Stalwart lists for ${list.key}`);
    else if (matches[0]) existingFor.set(list, matches[0]);
  }
  const desiredIds = new Set(lists.map(({ id }) => id));
  const retired = scope
    ? managed.filter(({ description }) => {
        const id = sourceId(description);
        return id !== undefined && !desiredIds.has(id);
      })
    : [];
  const retiredIds = new Set(retired.map(({ id }) => id));

  const addressKey = ({ name, domainId }: LocalAddress) => `${name.toLowerCase()}@${domainId}`;
  const existingOwners = new Map<string, string>();
  for (const list of inventory) {
    if (retiredIds.has(list.id)) continue;
    for (const address of [
      { name: list.name, domainId: list.domainId as string, enable: true },
      ...listAliases(list.aliases),
    ]) {
      if (address.enable) existingOwners.set(addressKey(address), list.id);
    }
  }
  const localAddress = (address: string): LocalAddress | undefined => {
    const [name, domain] = address.split("@");
    const domainId = domain && domainIds.get(domain);
    return name && domainId ? { name, domainId } : undefined;
  };

  const desired = new Map<ForwardingList, { primary: LocalAddress; aliases: (LocalAddress & { enable: true })[] }>();
  for (const list of lists) {
    if (conflicts.has(list)) continue;
    const primary = localAddress(list.address);
    const aliases = list.aliases.map(localAddress);
    if (!primary || aliases.some((alias) => !alias)) {
      conflict(list, "Each primary and alias address must use an enabled Stalwart domain");
      continue;
    }
    const existing = existingFor.get(list);
    const taken = [primary, ...(aliases as LocalAddress[])].some((address) => {
      const owner = existingOwners.get(addressKey(address));
      return owner !== undefined && owner !== existing?.id;
    });
    if (taken) {
      conflict(list, `Stalwart address conflict for ${list.key}`);
      continue;
    }
    desired.set(list, {
      primary,
      aliases: (aliases as LocalAddress[]).map((alias) => ({ ...alias, enable: true as const })),
    });
  }

  if (scope) {
    // Lists that keep their current Stalwart state: unmanaged lists and conflicting managed ones.
    const replaced = new Set([
      ...retiredIds,
      ...[...desired.keys()].flatMap((list) => existingFor.get(list)?.id ?? []),
    ]);
    const address = ({ name, domainId }: LocalAddress) => `${name}@${domainNames.get(domainId) ?? ""}`.toLowerCase();
    const remaining = inventory
      .filter(({ id }) => !replaced.has(id))
      .map((list) => ({
        id: list.id,
        key: list.id,
        address: address({ name: list.name, domainId: list.domainId as string }),
        aliases: listAliases(list.aliases)
          .filter(({ enable }) => enable)
          .map(address),
        recipients: isRecord(list.recipients) ? Object.keys(list.recipients) : [],
      }));
    for (const list of forwardingLoops([...desired.keys()], remaining)) {
      conflicts.add(list);
      desired.delete(list);
    }
  }

  const create = new Map<string, unknown>();
  const update = new Map<string, unknown>();
  const planned: MailListResult[] = retired.map(({ name, description }) => ({
    id: sourceId(description)!,
    key: name,
    change: "retire",
  }));
  for (const [index, list] of lists.entries()) {
    const target = desired.get(list);
    if (!target) {
      planned.push({ id: list.id, key: list.key, change: "conflict" });
      continue;
    }
    const existing = existingFor.get(list);
    const next = {
      ...target.primary,
      description: marker + list.id,
      aliases: Object.fromEntries(target.aliases.map((alias, position) => [position, alias])),
      recipients: Object.fromEntries(list.recipients.map((recipient) => [recipient, true])),
    };
    if (!existing) {
      create.set(`list${index}`, next);
      planned.push({ id: list.id, key: list.key, change: "create" });
    } else if (
      existing.name !== target.primary.name ||
      existing.domainId !== target.primary.domainId ||
      !isDeepStrictEqual(listAliases(existing.aliases), target.aliases) ||
      !isDeepStrictEqual(existing.recipients, next.recipients)
    ) {
      update.set(existing.id, next);
      planned.push({ id: list.id, key: list.key, change: "update" });
    } else {
      planned.push({ id: list.id, key: list.key, change: "unchanged" });
    }
  }

  if (action === "apply" && retiredIds.size) {
    const destroy = [...retiredIds];
    const { destroyed } = await stalwartRequest(url, stalwart.token, "x:MailingList/set", { destroy });
    if (!Array.isArray(destroyed) || !destroy.every((id) => destroyed.includes(id)))
      throw new Error("Stalwart rejected one or more list retirements. Run the plan again to see what remains.");
  }
  if (action === "apply" && (create.size || update.size)) {
    const result = await stalwartRequest(url, stalwart.token, "x:MailingList/set", {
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
