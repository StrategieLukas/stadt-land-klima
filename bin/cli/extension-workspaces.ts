import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";

/** The check runner, audit and image must all see the same deployable extensions. */
export function extensionWorkspaces(directory: string): { folder: string; name: string }[] {
  const root = JSON.parse(readFileSync(join(directory, "package.json"), "utf8"));
  const members: string[] = root.workspaces;
  const folders = readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(directory, entry.name, "package.json")))
    .map((entry) => entry.name)
    .sort();
  if (
    root.private !== true ||
    !folders.length ||
    !Array.isArray(members) ||
    !isDeepStrictEqual([...members].sort(), folders)
  ) {
    throw new Error("The private Directus workspace must list each extension directory exactly once.");
  }

  const { packages } = JSON.parse(readFileSync(join(directory, "package-lock.json"), "utf8"));
  if (!isDeepStrictEqual(packages?.[""]?.workspaces, members)) {
    throw new Error("Refresh the Directus workspace lockfile after changing its members.");
  }
  const names = new Set<string>();
  return folders.map((folder) => {
    const pkg = JSON.parse(readFileSync(join(directory, folder, "package.json"), "utf8"));
    const name: string = pkg.name;
    if (
      typeof name !== "string" ||
      !name ||
      names.has(name) ||
      !pkg["directus:extension"]?.type ||
      !pkg.scripts?.typecheck ||
      pkg.scripts?.prebuild !== "npm run typecheck" ||
      !pkg.scripts?.build
    ) {
      throw new Error(`Invalid or duplicate Directus extension in ${folder}.`);
    }
    names.add(name);
    if (pkg.overrides || existsSync(join(directory, folder, "package-lock.json"))) {
      throw new Error(`Use the shared Directus overrides and lockfile for ${folder}.`);
    }
    const link = packages[`node_modules/${name}`];
    const locked = packages[folder];
    if (
      !locked ||
      link?.link !== true ||
      link.resolved !== folder ||
      locked.version !== pkg.version ||
      ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"].some(
        (key) => !isDeepStrictEqual(locked[key], pkg[key]),
      )
    ) {
      throw new Error(`Refresh the Directus workspace lockfile for ${folder}.`);
    }
    return { folder, name };
  });
}

export async function buildExtensions(directory: string, jobs: number): Promise<void> {
  if (!Number.isInteger(jobs) || jobs < 1 || jobs > 8) throw new Error("Extension build jobs must be between 1 and 8.");

  const packages = extensionWorkspaces(directory);
  await npm(directory, ["ci", "--include=dev", "--ignore-scripts", "--no-audit", "--no-fund"]);
  let next = 0;
  let failed = false;
  async function worker() {
    while (!failed && next < packages.length) {
      const { name } = packages[next++]!;
      try {
        await npm(directory, ["run", "build", "--workspace", name]);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  }

  console.log(`Building ${packages.length} Directus extensions with ${jobs} workers.`);
  const results = await Promise.allSettled(Array.from({ length: Math.min(jobs, packages.length) }, worker));
  for (const result of results) {
    if (result.status === "rejected") throw result.reason;
  }
  // All workers share the SDK. Prune only after the final successful build.
  await npm(directory, ["prune", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"]);
}

async function npm(cwd: string, args: string[]): Promise<void> {
  await new Promise<void>((accept, reject) => {
    const child = spawn("npm", args, { cwd, stdio: "inherit" });
    child.once("error", reject);
    child.once("close", (code, signal) => {
      if (code === 0) accept();
      else reject(new Error(`${cwd}: npm ${args[0]} exited with ${code ?? signal}`));
    });
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [, , directory, jobs] = process.argv;
    if (!directory) throw new Error("Provide the extension workspace path.");
    await buildExtensions(resolve(directory), Number(jobs ?? "1"));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
