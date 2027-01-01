import { directusUrl } from "./createDirectusClient.ts";
import { relationId, requiredId } from "./models.ts";
import { readAccess } from "./roleAccess.ts";

export default async function syncRolePolicies(
  roleId: string | null,
  roleName: string,
  policyIds: string[],
  verbose = false,
) {
  const headers = {
    Authorization: `Bearer ${process.env.CLI_DIRECTUS_STATIC_TOKEN}`,
    "Content-Type": "application/json",
  };
  const existing = await readAccess("roles", roleId);
  const ids = new Set(existing.map((entry) => requiredId(relationId(entry.policy))));
  // Add first: a failed addition must not discard the previously working assignments.
  for (const policy of new Set(policyIds)) {
    if (ids.has(policy)) continue;
    const created = await fetch(`${directusUrl}/access`, {
      method: "POST",
      headers,
      body: JSON.stringify({ role: roleId, policy }),
    });
    if (!created.ok) throw new Error(`Adding policy attachment for ${roleName} failed: HTTP ${created.status}`);
  }
  for (const entry of existing) {
    if (policyIds.includes(requiredId(relationId(entry.policy)))) continue;
    const removed = await fetch(`${directusUrl}/access/${encodeURIComponent(requiredId(entry.id))}`, {
      method: "DELETE",
      headers,
    });
    if (!removed.ok) throw new Error(`Removing policy attachment for ${roleName} failed: HTTP ${removed.status}`);
  }
  if (verbose) console.info(`Policy attachments synchronized for role ${roleName}`);
}
