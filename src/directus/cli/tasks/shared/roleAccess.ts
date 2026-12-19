import { directusUrl } from "./createDirectusClient.ts";
import { AccessResponseSchema, relationId } from "./models.ts";

export function assertUniqueNames(kind: "policy" | "role", entries: { name: string; id?: string | null }[]) {
  const byName = new Map<string, string[]>();
  for (const { name, id } of entries) {
    const ids = byName.get(name) ?? [];
    ids.push(id ?? "YAML");
    byName.set(name, ids);
  }
  const duplicates = [...byName].filter(([, ids]) => ids.length > 1);
  if (duplicates.length) {
    const details = duplicates.map(([name, ids]) => `"${name}" (${ids.join(", ")})`).join("; ");
    throw new Error(`Duplicate Directus ${kind} names found: ${details}`);
  }
}

// A fresh Directus installation uses the translation key until the first SLK import.
export function assertPublicPolicies(names: string[]) {
  if (names.length !== 1 || (names[0] !== "Public" && names[0] !== "$t:public_label")) {
    throw new Error("Unexpected Public role policies. Review the assignments before importing or exporting roles.");
  }
}

/** A null role also describes every direct user assignment. Require an explicit null user for role operations. */
export async function readAccess(scope: "roles" | "users", roleId?: string | null) {
  const params = new URLSearchParams({
    limit: "-1",
    fields: "id,role,user,policy",
    [scope === "roles" ? "filter[user][_null]" : "filter[user][_nnull]"]: "true",
  });
  if (roleId === null) params.set("filter[role][_null]", "true");
  else if (roleId !== undefined) params.set("filter[role][_eq]", roleId);
  const response = await fetch(`${directusUrl}/access?${params}`, {
    headers: { Authorization: `Bearer ${process.env.CLI_DIRECTUS_STATIC_TOKEN}` },
  });
  if (!response.ok) throw new Error(`Reading policy attachments failed: HTTP ${response.status}`);
  const { data } = AccessResponseSchema.parse(await response.json());
  // Independently check the recipient even if a proxy or CMS ignored a filter.
  return data.filter((entry) => {
    if (scope === "users") return entry.user !== null;
    return entry.user === null && (roleId === undefined || relationId(entry.role) === roleId);
  });
}
