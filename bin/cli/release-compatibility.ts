import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import type { UpdateCommand } from "./release-update.ts";

function readFields(policy: string) {
  const fields = new Set<string>();
  for (const permission of parse(policy).permissions) {
    if (permission.action !== "read") continue;
    for (const field of permission.fields) fields.add(`${permission.collection}.${field}`);
  }
  return fields;
}

/** Never grant access on rollback. Retire a field from consumers one release before dropping its grant. */
export function removedReads(previous: string, next: string, retired: unknown): string[] {
  if (
    !Array.isArray(retired) ||
    !retired.every((value) => typeof value === "string" && /^[a-z0-9_]+\.(?:[a-z0-9_]+|\*)$/i.test(value))
  )
    throw new Error("Invalid retired frontend reads");
  const current = readFields(next);
  return [...readFields(previous)].filter((field) => !current.has(field) && !retired.includes(field));
}

export async function checkRollbackCompatibility(execute: UpdateCommand, active: string, target: string) {
  const path = "src/directus/policies/Frontend-Server.yaml";
  const retired = "podman/release/retired-reads.json";
  const git = (...args: string[]) => execute("git", args, { capture: true });
  if (!(await git("diff", "--name-only", active, target, "--", path))) return;
  const previous = await git("show", active + ":" + path);
  const next = await git("show", target + ":" + path);
  const reviewed: unknown = (await git("ls-tree", "--name-only", active, "--", retired))
    ? JSON.parse(await git("show", active + ":" + retired))
    : [];
  const missing = removedReads(previous, next, reviewed);
  if (missing.length)
    throw new Error(
      "Rollback would lose Frontend-Server reads. Retire them in a compatible release first: " + missing.join(", "),
    );
}

/** The SSH entry point can read the root-owned file before it changes account. */
export function gatewayStatus(repository: string, installed?: string) {
  const digest = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
  try {
    const actual = installed && /^[0-9a-f]{64}$/.test(installed) ? installed : digest("/etc/caddy/application.caddy");
    return actual === digest(join(repository, "caddy/application.caddy")) ? "current" : "drift";
  } catch {
    return "unverified";
  }
}
