/** Standalone Node 24 timer entrypoint for the application hosts and data2. */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

type Outcome = "ok" | "configuration" | "authentication" | "connection" | "submission" | "unavailable";
type Application = "staging" | "production";
type Mode = "smtp" | "delivery" | "digest";
const destinations = { staging: "slk-staging", production: "slk-prod", monitoring: "slk-data2" } as const;

export function probeOutcome(output: string, exitCode: number | null): Outcome {
  if (exitCode !== 0) return "unavailable";
  switch (output.trim()) {
    case "ok":
      return "ok";
    case "configuration":
      return "configuration";
    case "authentication":
      return "authentication";
    case "connection":
      return "connection";
    case "submission":
      return "submission";
    default:
      return "unavailable";
  }
}

function applicationProbe(mode: "smtp" | "delivery"): Outcome {
  const project = process.env.SLK_PODMAN_PROJECT;
  if (!project || !/^[a-z0-9][a-z0-9_-]{0,80}$/.test(project)) return "configuration";
  const credentials = process.env.CREDENTIALS_DIRECTORY;
  let input = "";
  if (mode === "delivery") {
    if (!credentials) return "configuration";
    input = readFileSync(join(credentials, "probe-recipient"), "utf8");
  }
  // No shell interpolation, credentials on argv, or forwarding the container's logs.
  const result = spawnSync(
    "/usr/bin/podman",
    [
      "--remote=false",
      "exec",
      "-i",
      project + "_directus_1",
      "/usr/local/bin/slk-env",
      "node",
      "/directus/cli/scripts/mailProbe.ts",
      mode,
    ],
    { input, encoding: "utf8", timeout: 35000, maxBuffer: 4096 },
  );
  return probeOutcome(result.stdout ?? "", result.status);
}

/** Allow the analyser's 30 minute execution budget after the 05:00 UTC window closes. */
export function expectedDigest(now: Date): string {
  const end = new Date(now);
  end.setUTCHours(5, 0, 0, 0);
  if (now.getTime() < end.getTime() + 30 * 60_000) end.setUTCDate(end.getUTCDate() - 1);
  return end.toISOString().replace(".000Z", "Z");
}

export function digestOutcome(lines: string, windowEnd: string, expectMistral: boolean): Outcome {
  const sent = new Set<string>();
  for (const line of lines.split("\n")) {
    if (!line.startsWith("{")) continue;
    try {
      const row: unknown = JSON.parse(line);
      if (
        row &&
        typeof row === "object" &&
        "event" in row &&
        row.event === "mail.sent" &&
        "window_end" in row &&
        row.window_end === windowEnd &&
        "report" in row &&
        (row.report === "digest" || row.report === "mistral")
      )
        sent.add(row.report);
    } catch {
      /* unrelated journal line */
    }
  }
  return sent.has("digest") && (!expectMistral || sent.has("mistral")) ? "ok" : "submission";
}

function checkDigest(): Outcome {
  const windowEnd = expectedDigest(new Date());
  const result = spawnSync(
    "/usr/bin/journalctl",
    [
      "--user",
      "--unit=ai-log-digest.service",
      "--no-pager",
      "--output=cat",
      "--since=@" + Date.parse(windowEnd) / 1000,
      "--grep=mail[.]sent",
    ],
    { encoding: "utf8", timeout: 10000, maxBuffer: 256 * 1024 },
  );
  if (result.status !== 0) return "unavailable";
  return digestOutcome(result.stdout, windowEnd, process.env.SLK_EXPECT_MISTRAL !== "false");
}

export function probeMetrics(mode: Mode, environment: Application | "monitoring", outcome: Outcome, now: Date): string {
  const labels = `host="${destinations[environment]}",environment="${environment}",check="${mode}"`;
  return [
    `slk_mail_check_timestamp_seconds{${labels}} ${Math.floor(now.getTime() / 1000)}`,
    `slk_mail_check_success{${labels}} ${Number(outcome === "ok")}`,
    `slk_mail_check_authentication_failed{${labels}} ${Number(outcome === "authentication")}`,
    `slk_mail_check_unavailable{${labels}} ${Number(outcome === "configuration" || outcome === "unavailable")}`,
    "",
  ].join("\n");
}

async function run(mode: string | undefined) {
  if (mode !== "smtp" && mode !== "delivery" && mode !== "digest") throw new Error("Invalid check");
  const target = process.env.SLK_MAIL_ENVIRONMENT;
  if (mode !== "digest" && target !== "production" && target !== "staging") throw new Error("Invalid environment");
  const environment = mode === "digest" ? "monitoring" : target === "staging" ? "staging" : "production";
  let outcome: Outcome;
  try {
    outcome = mode === "digest" ? checkDigest() : applicationProbe(mode);
  } catch {
    outcome = "unavailable";
  }
  const response = await fetch("http://127.0.0.1:8429/api/v1/import/prometheus", {
    method: "POST",
    body: probeMetrics(mode, environment, outcome, new Date()),
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("Metrics unavailable");
  console.info(`Mail check ${mode} returned ${outcome}`);
  if (outcome !== "ok") process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await run(process.argv[2]).catch(() => {
    console.error("Mail check could not publish metrics");
    process.exitCode = 1;
  });
}
