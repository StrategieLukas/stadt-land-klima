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

export function parseConfigMap(value: unknown, name: string): Map<string, string> {
  try {
    const parsed: unknown = typeof value === "string" ? JSON.parse(value.trim() || "{}") : value;
    if (!isRecord(parsed)) throw new Error();
    const entries = Object.entries(parsed);
    return new Map(
      entries.map(([key, entry]) => {
        if (!/^[a-z][a-z0-9_-]{0,79}$/.test(key) || typeof entry !== "string" || entry !== entry.trim() || !entry)
          throw new Error();
        return [key, entry];
      }),
    );
  } catch {
    throw new Error(`Invalid ${name} configuration`);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function parseAuthentikMailGroups(value: unknown) {
  const groups = parseConfigMap(value, "Authentik mail groups");
  if (
    groups.size > 100 ||
    new Set(groups.values()).size !== groups.size ||
    [...groups.values()].some((id) => !UUID.test(id))
  )
    throw new Error("Authentik mail groups require unique group UUIDs");
  return groups;
}

export type AuthentikMailGroup = {
  id: string;
  name: string;
  address: string;
  aliases: string[];
  recipients: string[];
};

function addressList(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 500) throw new Error("Invalid Authentik address list");
  return [...new Set(value.map(parseMailAddress))].sort();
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

export async function readAuthentikMailGroup(origin: string, token: string, id: string): Promise<AuthentikMailGroup> {
  if (!UUID.test(id) || !token) throw new Error("Authentik group access is not configured");
  const response = await fetch(new URL(`/api/v3/core/groups/${id}/`, serviceOrigin(origin)), {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`Authentik group read failed with HTTP ${response.status}`);
  const group: unknown = await response.json();
  if (
    !isRecord(group) ||
    group.pk !== id ||
    typeof group.name !== "string" ||
    !group.name.trim() ||
    !isRecord(group.attributes)
  )
    throw new Error("Invalid Authentik group response");
  const address = parseMailAddress(group.attributes.mail).toLowerCase();
  return {
    id,
    name: group.name.trim(),
    address,
    aliases: [...new Set(addressList(group.attributes.mailAlias).map((alias) => alias.toLowerCase()))]
      .filter((alias) => alias !== address)
      .sort(),
    recipients: addressList(group.attributes.mailRecipients),
  };
}
