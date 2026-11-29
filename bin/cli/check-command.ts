import { join } from "node:path";
import { checkPlan, type CheckProfile } from "./check-plan.ts";
import {
  createCheckDirectory,
  defaultCheckJobs,
  handleCheckOutputErrors,
  printCheckReport,
  runChecks,
  type OutputMode,
} from "./check-runner.ts";
import { checkSnapshot, reusableChecks } from "./check-snapshot.ts";
import { root, type Environment } from "./process.ts";

export async function checkCommand(options: {
  profile: CheckProfile;
  environment?: Environment;
  extensionScript?: "typecheck";
  only: string[];
  output: OutputMode;
  list: boolean;
  tail: number;
  timeoutSeconds?: number;
  jobs?: number;
  resume?: string;
  target?: "staging" | "production";
}): Promise<void> {
  handleCheckOutputErrors();
  if (!Number.isSafeInteger(options.tail) || options.tail < 1 || options.tail > 200)
    throw new Error("--tail must be an integer between 1 and 200.");
  if (
    options.timeoutSeconds !== undefined &&
    (!Number.isSafeInteger(options.timeoutSeconds) || options.timeoutSeconds < 1 || options.timeoutSeconds > 7200)
  )
    throw new Error("--timeout-seconds must be an integer between 1 and 7200.");
  if (options.jobs !== undefined && (!Number.isSafeInteger(options.jobs) || options.jobs < 1 || options.jobs > 16))
    throw new Error("--jobs must be an integer between 1 and 16.");
  const fullReady = options.profile === "ready" && options.only.length === 0 && !options.list;
  if (options.resume && !fullReady) throw new Error("--resume requires the full ready profile.");
  const jobs = options.jobs ?? defaultCheckJobs(options.profile, options.environment);
  const planOptions = {
    profile: options.profile,
    only: options.only,
    parallelLayouts: jobs > 1 && options.environment !== "production",
    ...(options.extensionScript ? { extensionScript: options.extensionScript } : {}),
    ...(options.target ? { target: options.target } : {}),
    reportDirectory: join(root, ".reports/checks/PLAN"),
  };
  const checks = checkPlan(planOptions);
  if (options.list) {
    if (options.output === "json") process.stdout.write(JSON.stringify({ profile: options.profile, checks }) + "\n");
    else
      for (const check of checks)
        process.stdout.write(
          `${check.id.padEnd(44)} ${check.group}${check.dependencies?.length ? ` (requires ${check.dependencies.join(", ")})` : ""}\n`,
        );
    return;
  }
  // The ready profile creates disposable CMS fixtures. Ambient test overrides
  // must not silently redirect those writes to staging or production.
  for (const check of checks.filter((check) => check.id === "dev")) {
    const offset = check.args.indexOf("src/run.ts") + 1;
    for (const value of check.args.slice(offset, offset + 2)) {
      const url = new URL(value);
      if (
        !["http:", "https:"].includes(url.protocol) ||
        !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
      )
        throw new Error(
          "check ready live tests require loopback URLs without credentials, queries or fragments. Use slk test explicitly for other isolated test environments.",
        );
    }
  }
  const directory = createCheckDirectory();
  const report = await runChecks(checkPlan({ ...planOptions, reportDirectory: directory }), {
    profile: options.profile,
    selectors: options.only,
    directory,
    output: options.output,
    tail: options.tail,
    jobs,
    ...(fullReady ? { snapshot: () => checkSnapshot(checks, options.timeoutSeconds) } : {}),
    ...(options.resume ? { resume: (snapshot: string) => reusableChecks(options.resume!, snapshot, checks) } : {}),
    ...(options.timeoutSeconds === undefined ? {} : { timeoutSeconds: options.timeoutSeconds }),
    ...(options.target ? { target: options.target } : {}),
  });
  printCheckReport(report, options.output);
  process.exitCode = report.interrupted ? 130 : report.ok ? 0 : 1;
}
