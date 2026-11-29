import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export async function buildExtensions(directory: string, jobs: number): Promise<void> {
  if (!Number.isInteger(jobs) || jobs < 1 || jobs > 8) throw new Error("Extension build jobs must be between 1 and 8.");

  const packages = readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(directory, entry.name, "package.json")))
    .map(({ name }) => name)
    .sort();
  let next = 0;
  let failed = false;
  async function worker() {
    while (!failed && next < packages.length) {
      const name = packages[next++]!;
      const cwd = join(directory, name);
      try {
        await npm(cwd, ["ci", "--include=dev", "--no-audit", "--no-fund"]);
        await npm(cwd, ["run", "build"]);
        await npm(cwd, ["prune", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"]);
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
    await buildExtensions(resolve(import.meta.dirname, "../../extensions"), Number(process.argv[2] ?? "1"));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
