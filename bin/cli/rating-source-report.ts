/** Standalone Node 24 timer entrypoint. Keep the report outside the CMS container. */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export function saveSourceReport(directory: string, run: (previous: string) => string) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const latest = join(directory, "latest.json");
  const report = run(existsSync(latest) ? readFileSync(latest, "utf8") : '{"sources":[]}');
  const data: unknown = JSON.parse(report);
  if (!data || typeof data !== "object" || !("sources" in data) || !Array.isArray(data.sources))
    throw new Error("Missing sources");
  const temporary = join(directory, "pending-" + process.pid + ".json");
  writeFileSync(temporary, report, { flag: "wx", mode: 0o600 });
  renameSync(temporary, latest);
  return data.sources.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const project = process.env.SLK_PODMAN_PROJECT;
  const directory = process.env.STATE_DIRECTORY;
  if (!project || !/^[a-z0-9][a-z0-9_-]{0,80}$/.test(project) || !directory)
    throw new Error("Missing report configuration");
  try {
    const count = saveSourceReport(directory, (input) => {
      const result = spawnSync(
        "/usr/bin/podman",
        [
          "--remote=false",
          "exec",
          "-i",
          project + "_directus_1",
          "/usr/local/bin/slk-env",
          "/directus/cli/node_modules/.bin/tsx",
          "/directus/cli/checkRatingSources.ts",
          "--check",
          "--previous",
          "-",
        ],
        { input, encoding: "utf8", maxBuffer: 128 * 1024 * 1024 },
      );
      if (result.status !== 0) throw new Error("Source check failed");
      return result.stdout;
    });
    console.log("Rating sources checked", count);
  } catch {
    console.error("Could not update the private rating source report.");
    process.exitCode = 1;
  }
}
