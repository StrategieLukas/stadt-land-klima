import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { test, type TestContext } from "node:test";
import { parse } from "yaml";
import { checkPlan, type Check, type PlanOptions } from "./check-plan.ts";
import { defaultCheckJobs, logExcerpt, npmInvocation, runChecks } from "./check-runner.ts";
import { checkSnapshot, reusableChecks } from "./check-snapshot.ts";
import { root } from "./process.ts";
import { extensionWorkspaces } from "./extension-workspaces.ts";

function fixture(t: TestContext): string {
  const directory = mkdtempSync(join(tmpdir(), "slk-checks-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}
const planOptions: PlanOptions = { profile: "quality", only: [], reportDirectory: join(tmpdir(), "slk-check-plan") };
const nodeCheck = (id: string, code: string, args: string[] = []): Check => ({
  id,
  group: "fixture",
  executable: process.execPath,
  args: ["-e", code, ...args],
  cwd: root,
});
const runOptions = (directory: string) => ({
  profile: "quality" as const,
  selectors: [],
  directory,
  output: "summary" as const,
  tail: 3,
});

test("selectors include prerequisites in order, reject typos, preserve release targeting and avoid duplicate unit runs", () => {
  assert.deepEqual(
    checkPlan({ ...planOptions, only: ["image.audit"] }).map((check) => check.id),
    ["runtime", "image.environment", "image.build", "image.audit"],
  );
  assert.throws(() => checkPlan({ ...planOptions, only: ["statci"] }), /Unknown check/);
  assert.throws(() => checkPlan({ ...planOptions, profile: "release" }), /requires --target/);
  assert.throws(() => checkPlan({ ...planOptions, target: "production" }), /only supported by release/);
  const ready = checkPlan({ ...planOptions, profile: "ready" });
  assert.deepEqual(
    checkPlan({ ...planOptions, profile: "ready", only: ["build"] }).map(({ id }) => id),
    [
      "runtime",
      "types.frontend.prepare",
      "build",
      "types.frontend.contexts",
      "types.frontend.templates",
      "types.frontend.inputs",
      "types.frontend.toolchains",
      "types.frontend",
      "lint.frontend",
    ],
  );
  assert.ok(ready.find(({ id }) => id === "build")!.args.includes("--ignore-scripts"));
  assert.ok(
    !checkPlan({ ...planOptions, profile: "native" })
      .find(({ id }) => id === "build")!
      .args.includes("--ignore-scripts"),
  );
  assert.equal(ready.filter((check) => check.id === "unit").length, 1);
  assert.equal(defaultCheckJobs("ready"), Math.min(8, availableParallelism()));
  assert.equal(defaultCheckJobs("ready", "production"), 1);
  assert.deepEqual(
    checkPlan({ ...planOptions, only: ["extensions"], extensionScript: "typecheck" })
      .slice(1)
      .map(({ args }) => args.at(-1))
      .filter((script) => script !== "typecheck"),
    [],
  );
  assert.ok(ready.find(({ id }) => id === "lint.frontend")!.dependencies!.includes("types.frontend.prepare"));
  assert.ok(!ready.find(({ id }) => id === "format")!.after!.includes("dev"));
  const browserOpts = checkPlan({ ...planOptions, profile: "ready", parallelLayouts: true });
  assert.equal(browserOpts.find(({ id }) => id === "dev")?.env?.SLK_TEST_PARALLEL_LAYOUT, "1");
  assert.equal(ready.at(-1)!.id, "format");
  assert.deepEqual(ready.find((check) => check.id === "diff")!.args, ["diff", "--check", "HEAD"]);
  assert.ok(ready.find((check) => check.id === "dev")!.dependencies!.includes("unit"));
  for (const target of ["staging", "production"] as const) {
    const plan = checkPlan({ ...planOptions, profile: "release", target });
    assert.ok(plan.slice(1).every((check) => check.resource === "release-browser"));
    assert.deepEqual(
      plan.map((check) => check.id),
      ["runtime", "public", "csp", "styles"],
    );
    assert.ok(
      plan
        .slice(1)
        .every(
          (check) =>
            check.args.at(-1) ===
            (target === "staging" ? "https://staging.stadt-land-klima.de" : "https://www.stadt-land-klima.de"),
        ),
    );
  }
});

test("all workflow gates use the shared runner and quality steps cover its complete plan", () => {
  const files = readdirSync(join(root, ".github/workflows"))
    .filter((name) => /\.ya?ml$/.test(name))
    .sort();
  assert.deepEqual(
    files,
    ["dependency-audit.yml", "native-frontend.yml", "quality.yml", "release-acceptance.yml"],
    "Register new workflows in the check runner and this parity test",
  );
  const covered = new Set<string>();
  for (const name of files) {
    const workflow = parse(readFileSync(join(root, ".github/workflows", name), "utf8")) as {
      on: { push?: { branches: string[] } };
      jobs: Record<string, { steps: { run?: string; uses?: string; if?: string; with?: Record<string, unknown> }[] }>;
    };
    if (name === "quality.yml") {
      for (const branch of ["staging", "main"])
        assert.ok(workflow.on.push?.branches.includes(branch), `Quality checks must run on pushes to ${branch}`);
    }
    for (const job of Object.values(workflow.jobs)) {
      const artifacts = job.steps.filter((step) => step.uses?.startsWith("actions/upload-artifact@"));
      assert.equal(artifacts.length, 1, `${name} must retain its check results`);
      assert.equal(artifacts[0]!.if, "always()");
      assert.equal(artifacts[0]!.with?.path, ".reports/checks/");
      assert.equal(artifacts[0]!.with?.["include-hidden-files"], true);
      assert.equal(artifacts[0]!.with?.["retention-days"], 14);
    }
    const commands = Object.values(workflow.jobs)
      .flatMap((job) => job.steps)
      .flatMap((step) => (step.run ? [step.run.trim()] : []));
    const runnerCommands = commands.filter((command) => command.startsWith("node bin/slk check "));
    assert.ok(runnerCommands.length > 0, `${name} must execute shared gates`);
    assert.ok(
      commands.some((command) => /npm ci[^\n]*--prefix bin(?: |$|\n)/.test(command)),
      `${name} must bootstrap the CLI`,
    );
    if (name === "quality.yml") {
      const installs = commands
        .join("\n")
        .split("\n")
        .filter((line) => line.includes("src/directus/extensions"));
      assert.deepEqual(
        installs.map((line) => line.trim()),
        ["npm ci --prefix src/directus/extensions --ignore-scripts"],
      );
    }
    for (const command of runnerCommands) {
      if (name === "quality.yml") {
        const selector = /--only ([\w.,-]+)/.exec(command)?.[1];
        assert.ok(selector, "Quality job steps must declare their scope");
        assert.match(command, /^node bin\/slk check quality /);
        for (const check of checkPlan({ ...planOptions, only: [selector] })) covered.add(check.id);
      } else if (name === "dependency-audit.yml") assert.match(command, /^node bin\/slk check audit --output full$/);
      else if (name === "native-frontend.yml") assert.match(command, /^node bin\/slk check native --output full$/);
      else assert.match(command, /^node bin\/slk check release --target "\$SLK_RELEASE_TARGET" --output full$/);
    }
    assert.ok(
      commands.every((command) => !/npm .*run (?:typecheck|lint|build|test:|audit:|format:)/.test(command)),
      "Gates belong in the shared plan, not inline workflow copies",
    );
  }
  assert.deepEqual(
    [...covered].sort(),
    checkPlan(planOptions)
      .map((check) => check.id)
      .sort(),
  );
});

test("exit statuses determine outcomes, logs are complete/private, excerpts are bounded, and unrelated checks continue", async (t) => {
  const directory = fixture(t);
  const literal = 'literal $(exit 99); "quoted" & argument';
  const report = await runChecks(
    [
      nodeCheck(
        "success",
        'console.log("error is just fixture text"); console.error("stderr fixture"); console.log(process.argv[1]);',
        [literal],
      ),
      nodeCheck(
        "failure",
        'console.log("first diagnostic"); console.log("x".repeat(100000)); console.log("last diagnostic"); process.exitCode = 17;',
      ),
      {
        ...nodeCheck(
          "blocked",
          `require("node:fs").writeFileSync(${JSON.stringify(join(directory, "must-not-exist"))}, "bad")`,
        ),
        dependencies: ["failure"],
      },
      nodeCheck("independent", 'console.log("still ran")'),
    ],
    runOptions(directory),
  );
  assert.equal(report.ok, false);
  assert.deepEqual(
    report.checks.map((check) => check.status),
    ["passed", "failed", "blocked", "passed"],
  );
  assert.equal(report.checks[1]!.exitCode, 17);
  assert.ok(report.checks[1]!.excerpt.length <= 12000);
  assert.match(report.checks[1]!.excerpt, /last diagnostic/);
  assert.match(readFileSync(report.checks[1]!.log!, "utf8"), /first diagnostic/);
  assert.ok(readFileSync(report.checks[1]!.log!, "utf8").length > 100000);
  assert.ok(readFileSync(report.checks[0]!.log!, "utf8").includes(literal));
  assert.match(readFileSync(report.checks[0]!.log!, "utf8"), /stderr fixture/);
  assert.equal(existsSync(join(directory, "must-not-exist")), false);
  assert.equal(JSON.parse(readFileSync(join(directory, "report.json"), "utf8")).ok, false);
  if (process.platform !== "win32") assert.equal(statSync(report.checks[0]!.log!).mode & 0o777, 0o600);
  assert.equal(logExcerpt(report.checks[1]!.log!, 1), "last diagnostic");
});

test("missing executables and timeouts cannot pass, even if a process exits zero on termination", async (t) => {
  const directory = fixture(t);
  const report = await runChecks(
    [
      { id: "missing", group: "fixture", executable: join(directory, "no-such-tool"), args: [], cwd: root },
      {
        ...nodeCheck("timeout", 'process.on("SIGTERM", () => process.exit(0)); setInterval(() => {}, 1000);'),
        timeoutSeconds: 0.3,
      },
    ],
    runOptions(directory),
  );
  assert.equal(report.ok, false);
  assert.equal(report.checks[0]!.status, "failed");
  assert.match(report.checks[0]!.reason!, /Could not start/);
  assert.equal(report.checks[1]!.status, "failed");
  assert.match(report.checks[1]!.reason!, /Timed out/);
});

test("interruption records failed/blocked outcomes and always writes a final unsuccessful report", async (t) => {
  const directory = fixture(t);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 200);
  t.after(() => clearTimeout(timer));
  const report = await runChecks(
    [nodeCheck("waiting", "setInterval(() => {}, 1000)"), nodeCheck("later", 'console.log("must not run")')],
    { ...runOptions(directory), signal: controller.signal },
  );
  assert.equal(report.interrupted, true);
  assert.equal(report.ok, false);
  assert.deepEqual(
    report.checks.map((check) => check.status),
    ["failed", "blocked"],
  );
  assert.ok(report.finishedAt);
  assert.equal(JSON.parse(readFileSync(join(directory, "report.json"), "utf8")).interrupted, true);
});

test("parallel gates overlap while shared resources and ordering barriers stay exclusive", async (t) => {
  const directory = fixture(t);
  const marker = join(directory, "a-running");
  const observed = join(directory, "b-overlapped");
  const report = await runChecks(
    [
      {
        ...nodeCheck(
          "a",
          `
      const fs = require("node:fs");
      fs.writeFileSync(process.argv[1], "");
      const timer = setInterval(() => {
        if (!fs.existsSync(process.argv[2])) return;
        fs.unlinkSync(process.argv[1]);
        clearInterval(timer);
      }, 20);
    `,
          [marker, observed],
        ),
        resource: "frontend",
        timeoutSeconds: 5,
      },
      {
        ...nodeCheck("same-resource", 'if (require("node:fs").existsSync(process.argv[1])) process.exit(1)', [marker]),
        resource: "frontend",
      },
      nodeCheck(
        "independent",
        `
      const fs = require("node:fs");
      const timer = setInterval(() => {
        if (!fs.existsSync(process.argv[1])) return;
        fs.writeFileSync(process.argv[2], "");
        clearInterval(timer);
      }, 20);
      process.exitCode = 3;
    `,
        [marker, observed],
      ),
      { ...nodeCheck("after-failure", ""), after: ["independent", "same-resource"] },
      { ...nodeCheck("requires-success", ""), dependencies: ["independent"] },
    ],
    { ...runOptions(directory), jobs: 2, timeoutSeconds: 5 },
  );
  assert.deepEqual(
    report.checks.map(({ status }) => status),
    ["passed", "passed", "failed", "passed", "blocked"],
  );
  assert.ok(existsSync(observed));
});

test("readiness reuse requires matching source and bundle evidence and reruns failed and live gates", async (t) => {
  const checkout = fixture(t);
  const reportRoot = join(checkout, "reports");
  const first = join(reportRoot, "first");
  const retry = join(reportRoot, "retry");
  const frontend = join(checkout, "src/frontend");
  const bundle = join(checkout, "src/directus/extensions/test/dist");
  mkdirSync(frontend, { recursive: true });
  mkdirSync(bundle, { recursive: true });
  mkdirSync(first, { recursive: true });
  mkdirSync(retry);
  execFileSync("git", ["init", "-q"], { cwd: checkout });
  writeFileSync(join(checkout, ".gitignore"), "/reports/\n");
  writeFileSync(join(frontend, "source.ts"), "");
  const bundleFile = join(bundle, "app.js");
  const plan = [
    {
      ...nodeCheck("compile", 'require("node:fs").writeFileSync(process.argv[1], "generated")', [bundleFile]),
      reusable: true,
    },
    { ...nodeCheck("failure", "process.exitCode = 9"), reusable: true },
    { ...nodeCheck("live", ""), dependencies: ["compile"] },
  ];
  const snapshot = () => checkSnapshot(plan, undefined, checkout);
  const initial = await runChecks(plan, { ...runOptions(first), profile: "ready", snapshot });
  const toolCall = process.env.CODEX_TOOL_CALL_ID;
  process.env.CODEX_TOOL_CALL_ID = "retry-in-a-different-tool-call";
  t.after(() => {
    if (toolCall === undefined) delete process.env.CODEX_TOOL_CALL_ID;
    else process.env.CODEX_TOOL_CALL_ID = toolCall;
  });
  assert.equal(initial.ok, false);
  assert.equal(initial.resumable, true);
  const filename = join(first, "report.json");
  const resumed = await runChecks(plan, {
    ...runOptions(retry),
    profile: "ready",
    snapshot,
    resume: (signature) => reusableChecks(filename, signature, plan, reportRoot),
  });
  assert.deepEqual(
    resumed.checks.map(({ reusedFrom }) => reusedFrom),
    [filename, undefined, undefined],
  );
  assert.equal(resumed.checks[1]!.exitCode, 9);
  assert.equal(resumed.checks[2]!.status, "passed");
  writeFileSync(join(frontend, "source.ts"), "changed");
  assert.throws(() => reusableChecks(filename, snapshot().files, plan, reportRoot), /current inputs must match/);
  writeFileSync(join(frontend, "source.ts"), "");
  writeFileSync(bundleFile, "changed");
  assert.throws(() => reusableChecks(filename, snapshot().files, plan, reportRoot), /current inputs must match/);
});

function extensionFixture(directory: string) {
  const members = ["a", "b", "c"];
  const packages: Record<string, unknown> = { "": { workspaces: members } };
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, "package.json"), JSON.stringify({ private: true, workspaces: members }));
  for (const folder of members) {
    const name = "extension-" + folder;
    const pkg = {
      name,
      version: "1.0.0",
      "directus:extension": { type: "hook" },
      scripts: { build: "bundle", typecheck: "tsc", prebuild: "npm run typecheck" },
    };
    mkdirSync(join(directory, folder));
    writeFileSync(join(directory, folder, "package.json"), JSON.stringify(pkg));
    packages[folder] = { name, version: pkg.version };
    packages["node_modules/" + name] = { resolved: folder, link: true };
  }
  writeFileSync(join(directory, "package-lock.json"), JSON.stringify({ packages }));
}

test("workspace manifests and installed lock data invalidate saved checks", (t) => {
  const checkout = fixture(t);
  const dir = join(checkout, "src/directus/extensions");
  extensionFixture(dir);
  execFileSync("git", ["init", "-q"], { cwd: checkout });
  writeFileSync(join(checkout, ".gitignore"), "node_modules/\n");
  mkdirSync(join(checkout, "src/frontend"));
  mkdirSync(join(dir, "node_modules"));
  const fingerprint = () => checkSnapshot([], undefined, checkout).source;
  for (const file of ["package-lock.json", "a/package.json", "node_modules/.package-lock.json"]) {
    const before = fingerprint();
    writeFileSync(join(dir, file), "changed");
    assert.notEqual(fingerprint(), before, file);
  }
});

test("extension checks cover every workspace once and select its package by name", () => {
  const directory = join(root, "src/directus/extensions");
  const expected = readdirSync(directory)
    .filter((folder) => existsSync(join(directory, folder, "package.json")))
    .sort();
  assert.ok(expected.length > 0);
  for (const script of ["typecheck", "build"] as const) {
    const checks = checkPlan({
      ...planOptions,
      only: ["extensions"],
      ...(script === "typecheck" ? { extensionScript: script } : {}),
    }).filter((check) => check.group === "extensions");
    assert.deepEqual(
      checks.map((check) => check.id),
      expected.map((folder) => "extensions." + folder),
    );
    for (const check of checks) {
      const folder = check.id.slice("extensions.".length);
      const pkg = JSON.parse(readFileSync(join(directory, folder, "package.json"), "utf8"));
      assert.deepEqual(check.args, ["--prefix", "src/directus/extensions", "--workspace", pkg.name, "run", script]);
    }
  }
});

test("workspace inventory rejects missing, duplicate, stale and individually locked members", (t) => {
  const dir = fixture(t);
  extensionFixture(dir);
  const a = join(dir, "a/package.json");
  const pkg = JSON.parse(readFileSync(a, "utf8"));
  mkdirSync(join(dir, "shared"));
  mkdirSync(join(dir, "node_modules"));
  assert.deepEqual(
    extensionWorkspaces(dir).map(({ name }) => name),
    ["extension-a", "extension-b", "extension-c"],
  );
  writeFileSync(join(dir, "shared/package.json"), "{}");
  assert.throws(() => extensionWorkspaces(dir), /each extension directory/);
  rmSync(join(dir, "shared/package.json"));
  writeFileSync(a, JSON.stringify({ ...pkg, scripts: {} }));
  assert.throws(() => extensionWorkspaces(dir), /Invalid or duplicate/);
  writeFileSync(a, JSON.stringify({ ...pkg, dependencies: { missing: "1.0.0" } }));
  assert.throws(() => extensionWorkspaces(dir), /lockfile for a/);
  writeFileSync(a, JSON.stringify(pkg));
  writeFileSync(join(dir, "a/package-lock.json"), "{}");
  assert.throws(() => extensionWorkspaces(dir), /shared Directus overrides/);
  rmSync(join(dir, "a/package-lock.json"));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ private: true, workspaces: ["a", "a", "b", "c"] }));
  assert.throws(() => extensionWorkspaces(dir), /each extension directory/);
});

test(
  "image builder installs once, waits for all active builds and prunes only on success",
  { skip: process.platform === "win32" },
  (t) => {
    const directory = fixture(t);
    const extensions = join(directory, "extensions");
    extensionFixture(extensions);
    const toolDir = join(directory, "tools");
    mkdirSync(toolDir);
    writeFileSync(
      join(toolDir, "npm"),
      String.raw`#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
const phase = args[0];
const log = process.env.SLK_EXTENSION_TEST_LOG;
function record(line) { fs.appendFileSync(log, line + "\n"); }
if (process.cwd() !== process.env.SLK_EXTENSION_ROOT) process.exit(100);
if (phase === "ci") {
  if (!args.includes("--include=dev") || !args.includes("--ignore-scripts")) process.exit(101);
  record("ci");
  if (process.env.SLK_EXTENSION_TEST_FAILURE === "9") process.exit(9);
} else if (phase === "prune") {
  if (!args.includes("--omit=dev") || !args.includes("--ignore-scripts")) process.exit(102);
  record("prune");
} else {
  if (args.slice(0, 3).join(" ") !== "run build --workspace") process.exit(103);
  const name = args[3];
  record(name);
  if (name === "extension-a") {
    const timer = setInterval(() => {
      if (!fs.readFileSync(log, "utf8").includes("extension-b")) return;
      clearInterval(timer);
      process.exitCode = Number(process.env.SLK_EXTENSION_TEST_FAILURE);
    }, 10);
  }
  if (name === "extension-b") setTimeout(() => record("finished-b"), 450);
}
`,
      { mode: 0o755 },
    );
    function run(failure: number) {
      const log = join(directory, "stages-" + failure);
      const result = spawnSync(process.execPath, [join(root, "bin/cli/extension-workspaces.ts"), extensions, "2"], {
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: toolDir + ":" + process.env.PATH,
          SLK_EXTENSION_ROOT: extensions,
          SLK_EXTENSION_TEST_LOG: log,
          SLK_EXTENSION_TEST_FAILURE: String(failure),
        },
        timeout: 10000,
      });
      assert.ok(existsSync(log), result.stderr);
      return { result, stages: readFileSync(log, "utf8").trim().split("\n") };
    }
    const passed = run(0);
    assert.equal(passed.result.status, 0, passed.result.stderr);
    assert.equal(passed.stages[0], "ci");
    assert.equal(passed.stages.at(-1), "prune");
    assert.deepEqual(passed.stages.slice(1, -1).sort(), ["extension-a", "extension-b", "extension-c", "finished-b"]);
    const installFailure = run(9);
    assert.equal(installFailure.result.status, 1, installFailure.result.stderr);
    assert.match(installFailure.result.stderr, /npm ci exited with 9/);
    assert.deepEqual(installFailure.stages, ["ci"]);
    const failed = run(7);
    assert.equal(failed.result.status, 1, failed.result.stderr);
    assert.match(failed.result.stderr, /npm run exited with 7/);
    assert.deepEqual(failed.stages.sort(), ["ci", "extension-a", "extension-b", "finished-b"]);
  },
);

test("CLI JSON stdout stays machine readable, npm keeps argv boundaries, and native results identify their host", (t) => {
  const output = execFileSync(
    process.execPath,
    [join(root, "bin/slk"), "check", "native", "--only", "runtime", "--output", "json"],
    { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  const report = JSON.parse(output);
  t.after(() => rmSync(report.directory, { recursive: true, force: true }));
  assert.equal(report.ok, true);
  assert.equal(report.platform, process.platform);
  assert.ok(report.pending.length > 0);
  assert.equal(report.checks.length, 1);
  assert.equal(report.checks[0].id, "runtime");
  const literal = '$(exit 99); "quoted" & argument';
  const invocation = npmInvocation(["--version", literal]);
  assert.equal(invocation.executable, process.execPath);
  assert.ok(invocation.args[0]!.endsWith("npm-cli.js"));
  assert.equal(invocation.args.at(-1), literal);
});

test("brief output shows counts and failure locations while retaining private diagnostics", (t) => {
  const directory = fixture(t);
  const checks = [
    nodeCheck("passing-check", 'console.log("successful child output")'),
    nodeCheck("failing-check", 'console.error("failure diagnostic"); process.exitCode = 17'),
    { ...nodeCheck("blocked-check", ""), dependencies: ["failing-check"] },
  ];
  const code = `
    import { runChecks, printCheckReport } from ${JSON.stringify(new URL("./check-runner.ts", import.meta.url).href)};
    const report = await runChecks(${JSON.stringify(checks)}, ${JSON.stringify({
      ...runOptions(directory),
      output: "brief",
    })});
    printCheckReport(report, "brief");
    process.exitCode = report.ok ? 0 : 1;
  `;
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", code], {
    cwd: root,
    encoding: "utf8",
    timeout: 10000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.equal(result.stderr, "");
  assert.match(result.stdout, /1 passed, 1 failed, 1 blocked/);
  assert.match(result.stdout, /FAILED\s+failing-check .*Exited 17/);
  assert.match(result.stdout, /BLOCKED\s+blocked-check .*Requires passing: failing-check/);
  assert.doesNotMatch(result.stdout, /passing-check|successful child output|failure diagnostic/);

  const failureLog = join(directory, "failing-check.log");
  const reportPath = join(directory, "report.json");
  assert.ok(result.stdout.includes(`Log: ${failureLog}`));
  assert.ok(result.stdout.includes(`Report: ${reportPath}`));
  assert.equal(readFileSync(failureLog, "utf8").trim(), "failure diagnostic");
  assert.equal(readFileSync(join(directory, "passing-check.log"), "utf8").trim(), "successful child output");
  const report = JSON.parse(readFileSync(reportPath, "utf8"));
  assert.equal(report.ok, false);
  assert.equal(report.checks[1].excerpt, "failure diagnostic");
});

test("CLI rejects a nonlocal live target before executing any checks", () => {
  assert.throws(
    () =>
      execFileSync(process.execPath, [join(root, "bin/slk"), "check", "ready", "--only", "dev"], {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, SLK_TEST_BACKEND_URL: "https://www.stadt-land-klima.de/backend" },
      }),
    /require loopback URLs/,
  );
});

test("check CLI boots with only bin dependencies, as audit/native/release jobs require", (t) => {
  const directory = fixture(t);
  mkdirSync(join(directory, "bin"));
  cpSync(join(root, "bin/cli"), join(directory, "bin/cli"), { recursive: true });
  cpSync(join(root, "bin/lib"), join(directory, "bin/lib"), { recursive: true });
  for (const path of ["bin/slk", "bin/package.json", ".node-version"]) {
    mkdirSync(join(directory, path, ".."), { recursive: true });
    cpSync(join(root, path), join(directory, path));
  }
  symlinkSync(join(root, "bin/node_modules"), join(directory, "bin/node_modules"), "junction");
  const output = execFileSync(
    process.execPath,
    [join(directory, "bin/slk"), "check", "native", "--only", "runtime", "--output", "json"],
    {
      cwd: directory,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  assert.equal(JSON.parse(output).ok, true);
  assert.equal(existsSync(join(directory, "src/directus/cli/node_modules")), false);
  assert.equal(existsSync(join(directory, "src/frontend/node_modules")), false);
});

test("full output and the private log preserve a large stream byte-for-byte", (t) => {
  const directory = fixture(t);
  const size = 2 * 1024 * 1024;
  const code = `
    import { runChecks } from ${JSON.stringify(new URL("./check-runner.ts", import.meta.url).href)};
    const report = await runChecks([${JSON.stringify(nodeCheck("large", `process.stdout.write("a".repeat(${size}))`))}],
      ${JSON.stringify({ ...runOptions(directory), output: "full" })});
    if (!report.ok) process.exitCode = 1;
  `;
  const output = execFileSync(process.execPath, ["--input-type=module", "-e", code], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 4 * 1024 * 1024,
    timeout: 10000,
    stdio: ["ignore", "pipe", "pipe"],
  });
  assert.equal(output.length, size);
  assert.equal(statSync(join(directory, "large.log")).size, size);
  assert.ok(/^a+$/.test(output));
});

test("a closed output consumer neither crashes the runner nor hides a subsequent failing check", async (t) => {
  const directory = fixture(t);
  const code = `
    import { runChecks, printCheckReport } from ${JSON.stringify(new URL("./check-runner.ts", import.meta.url).href)};
    const report = await runChecks(${JSON.stringify([
      nodeCheck("stream", 'process.stdout.write("a".repeat(2 * 1024 * 1024))'),
      nodeCheck("failure", "process.exitCode = 17"),
    ])}, ${JSON.stringify({ ...runOptions(directory), output: "full" })});
    printCheckReport(report, "full");
    process.exitCode = report.ok ? 0 : 1;
  `;
  const child = spawn(process.execPath, ["--input-type=module", "-e", code], {
    cwd: root,
    stdio: ["ignore", "pipe", "ignore"],
  });
  child.stdout.destroy();
  const timer = setTimeout(() => child.kill("SIGKILL"), 10000);
  t.after(() => clearTimeout(timer));
  const exitCode = await new Promise<number | null>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
  assert.equal(exitCode, 1);
  const report = JSON.parse(readFileSync(join(directory, "report.json"), "utf8"));
  assert.equal(report.checks[0].status, "passed");
  assert.equal(report.checks[1].exitCode, 17);
  assert.equal(report.ok, false);
  assert.equal(statSync(join(directory, "stream.log")).size, 2 * 1024 * 1024);
});

test("a stalled full-output consumer cannot prevent a check's timeout from completing its report", async (t) => {
  const directory = fixture(t);
  const code = `
    import { runChecks } from ${JSON.stringify(new URL("./check-runner.ts", import.meta.url).href)};
    const report = await runChecks(${JSON.stringify([
      {
        ...nodeCheck(
          "blocked-output",
          'process.stdout.write("a".repeat(8 * 1024 * 1024)); setInterval(() => {}, 1000)',
        ),
        timeoutSeconds: 0.3,
      },
    ])}, ${JSON.stringify({ ...runOptions(directory), output: "full" })});
    process.exitCode = report.ok ? 0 : 1;
  `;
  const child = spawn(process.execPath, ["--input-type=module", "-e", code], {
    cwd: root,
    stdio: ["ignore", "pipe", "ignore"],
  });
  const exited = new Promise<number | null>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
  t.after(() => {
    child.stdout.resume();
    child.kill("SIGKILL");
  });
  const path = join(directory, "report.json");
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (existsSync(path) && JSON.parse(readFileSync(path, "utf8")).finishedAt) break;
    await delay(20);
  }
  const report = JSON.parse(readFileSync(path, "utf8"));
  assert.ok(report.finishedAt, "The check must finish even while its output consumer is stalled");
  assert.equal(report.ok, false);
  assert.match(report.checks[0].reason, /Timed out/);
  child.stdout.resume();
  assert.equal(await exited, 1);
});
