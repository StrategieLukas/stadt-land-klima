import path from "path";
import type { TaskOptions } from "../shared/models.ts";
import importPolicies, { readPolicyDefinitions } from "./importPolicies.ts";
import importRoles, { readRoleDefinitions } from "./importRoles.ts";

// Preflight both directories before the first schema, policy or role write.
export function readAccessDefinitions(src: string) {
  const roles = readRoleDefinitions(path.join(src, "roles"), true);
  const policies = readPolicyDefinitions(path.join(src, "policies"));
  const publicName = roles.find((role) => role.name === "Public")?.policies?.[0];
  const publicPolicy = policies.find((policy) => policy.name === publicName);
  // Omitting these flags on update would preserve any existing elevated access.
  if (publicPolicy?.admin_access !== false || publicPolicy.app_access !== false)
    throw new Error("Missing or privileged Public policy definition in complete import.");
  return { roles, policies };
}

/**
 * Import roles and policies for Directus v11+.
 *
 * Source directory structure:
 * - {src}/policies/  - policy YAML files
 * - {src}/roles/     - role YAML files
 */
async function importRolesAndPolicies(
  src: string,
  options: TaskOptions = {},
  { roles, policies } = readAccessDefinitions(src),
) {
  try {
    if (options.verbose) console.info("Importing policies...");
    await importPolicies(path.join(src, "policies"), options, policies);

    if (options.verbose) console.info("Importing roles...");
    await importRoles(path.join(src, "roles"), options, roles);

    if (options.verbose) console.info("Roles and policies imported");
  } catch (err) {
    console.error(err);
    throw err;
  }
}

export default importRolesAndPolicies;
