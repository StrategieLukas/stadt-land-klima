import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readlinkSync, readdirSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import type { Check } from "./check-plan.ts";
import type { CheckReport, CheckResult } from "./check-runner.ts";
import { root } from "./process.ts";

const reportRoot = join(root, ".reports/checks");
const generatedBundle = /^src\/directus\/extensions\/[^/]+\/dist\//;

export function checkSnapshot(plan: Check[], timeout?: number, checkout = root): { source: string; files: string } {
  const tracked = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    cwd: checkout,
    maxBuffer: 32 * 1024 * 1024,
  })
    .toString("utf8")
    .split("\0")
    .filter(Boolean);
  const paths = [...new Set(tracked)].sort();
  const source = createHash("sha256");
  const outputs = createHash("sha256");
  const environment = Object.entries(process.env)
    .filter(
      ([key]) =>
        !["_", "PWD", "OLDPWD", "SHLVL", "TERM", "COLORTERM", "COLUMNS", "LINES"].includes(key) &&
        !/^CODEX_(?:SESSION|THREAD|TOOL_CALL)_ID$/.test(key),
    )
    .sort(([left], [right]) => left.localeCompare(right));
  source.update(
    JSON.stringify([
      plan,
      timeout,
      checkout,
      process.execPath,
      process.platform,
      process.arch,
      process.version,
      environment,
    ]),
  );

  function addFile(path: string, digest: typeof source) {
    const filename = join(checkout, path);
    const info = lstatSync(filename, { throwIfNoEntry: false });
    digest.update(JSON.stringify([path, info?.mode ?? null]));
    if (!info) return;
    if (!info.isFile() && !info.isSymbolicLink()) throw new Error(`Unsupported check snapshot entry: ${path}`);
    if (info.isSymbolicLink()) digest.update(JSON.stringify(readlinkSync(filename)));
    digest.update(createHash("sha256").update(readFileSync(filename)).digest());
  }

  for (const path of paths) addFile(path, generatedBundle.test(path) ? outputs : source);
  for (const path of paths.filter((path) => basename(path) === "package-lock.json")) {
    addFile(join(dirname(path), "node_modules", ".package-lock.json"), source);
  }
  for (const directory of [".", "src/frontend"]) {
    for (const name of readdirSync(join(checkout, directory))
      .filter((name) => /^\.env(?:\.|$)/.test(name))
      .sort())
      addFile(join(directory, name), source);
  }
  const fingerprint = source.digest("hex");
  return { source: fingerprint, files: outputs.update(fingerprint).digest("hex") };
}

export function reusableChecks(
  filename: string,
  snapshot: string,
  plan: Check[],
  localReports = reportRoot,
): Map<string, CheckResult> {
  const file = resolve(filename);
  const folder = dirname(file);
  if (basename(file) !== "report.json" || dirname(folder) !== localReports || realpathSync(file) !== file)
    throw new Error("--resume requires a report.json from this checkout's private check directory.");

  const report = JSON.parse(readFileSync(file, "utf8")) as Partial<CheckReport>;
  if (
    report.version !== 1 ||
    report.profile !== "ready" ||
    !Array.isArray(report.selectors) ||
    report.selectors.length ||
    !report.finishedAt ||
    report.resumable !== true ||
    report.snapshot !== snapshot ||
    !Array.isArray(report.checks) ||
    report.checks.length !== plan.length
  )
    throw new Error("Cannot resume readiness. The previous full report and the current inputs must match.");

  const result = new Map<string, CheckResult>();
  for (const check of plan.filter(({ reusable }) => reusable)) {
    const original = report.checks.find((item) => item.id === check.id);
    if (
      original?.status !== "passed" ||
      original.exitCode !== 0 ||
      original.signal !== null ||
      original.reason !== null
    )
      continue;
    // Reuse existing evidence from a prior fresh execution. A second retry may
    // still reference the report that actually ran this gate.
    const evidence = original.reusedFrom ?? file;
    const evidencePath = resolve(evidence);
    const log = join(dirname(evidencePath), `${check.id}.log`);
    if (
      basename(evidencePath) !== "report.json" ||
      dirname(dirname(evidencePath)) !== localReports ||
      !lstatSync(log, { throwIfNoEntry: false })?.isFile() ||
      realpathSync(log) !== log
    )
      throw new Error(`Missing local readiness evidence for ${check.id}.`);
    result.set(check.id, { ...original, log, reusedFrom: evidencePath, durationMs: 0 });
  }
  return result;
}
