// Run inside the application image after development dependencies have been pruned.
// Ask the pinned Directus runtime to parse the same manifests it will load at startup.
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

type Extension = {
  path: string;
  type: string;
  entrypoint: string | { app?: string; api?: string };
};

const directory = "/directus/extensions";
assert.ok(!existsSync(join(directory, "node_modules/@directus/extensions-sdk")), "Extension SDK was not pruned");
const host = createRequire("/directus/package.json");
const api = createRequire(host.resolve("@directus/api"));
const { resolveFsExtensions, API_EXTENSION_TYPES } = (await import(api.resolve("@directus/extensions/node"))) as {
  resolveFsExtensions(path: string): Promise<Map<string, Extension>>;
  API_EXTENSION_TYPES: readonly string[];
};
const expected: string[] = JSON.parse(readFileSync(join(directory, "package.json"), "utf8")).workspaces;
const extensions = await resolveFsExtensions(directory);
assert.ok(expected.length, "Empty extension workspace");
assert.deepEqual([...extensions.keys()].sort(), expected.sort(), "Directus discovered unexpected extensions");
for (const { path, type, entrypoint } of extensions.values()) {
  const files = typeof entrypoint === "string" ? [entrypoint] : Object.values(entrypoint);
  for (const file of files) assert.ok(statSync(join(path, file)).size > 0, "Empty Directus bundle in " + path);
  const server = typeof entrypoint === "string" ? API_EXTENSION_TYPES.includes(type) && entrypoint : entrypoint.api;
  if (server) await import(pathToFileURL(join(path, server)).href);
}
console.log(`Directus discovered and verified ${extensions.size} extensions after npm prune.`);
