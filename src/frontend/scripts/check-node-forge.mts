import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Verify the upstream fixed release instead of mutating installed dependencies. */
export function checkNodeForge(directory: string): void {
  const metadata: unknown = JSON.parse(readFileSync(join(directory, "package.json"), "utf8"));
  if (
    !metadata ||
    typeof metadata !== "object" ||
    !("name" in metadata) ||
    metadata.name !== "node-forge" ||
    !("version" in metadata) ||
    metadata.version !== "1.4.4"
  )
    throw new Error("Reassess the node-forge security check against the installed upstream version");
  const digest = createHash("sha256")
    .update(readFileSync(join(directory, "lib/rsa.js")))
    .digest("hex");
  if (digest !== "7de298acd2ecc2124763430c9d139a2c4cdf9958b1402962f7455703e992cb63")
    throw new Error("Unexpected node-forge verifier source");
}

export function installedNodeForge(): string {
  const nitro = createRequire(import.meta.resolve("nitropack"));
  const listener = createRequire(nitro.resolve("listhen"));
  return dirname(listener.resolve("node-forge/package.json"));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  checkNodeForge(installedNodeForge());
  console.log("Upstream node-forge 1.4.4 verifier integrity checked.");
}
