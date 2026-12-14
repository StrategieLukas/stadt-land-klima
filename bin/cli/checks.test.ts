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

test(
  "Directus image extension workers preserve stage order and wait for running packages on failure",
  {
    skip: process.platform === "win32",
  },
  (t) => {
    const directory = fixture(t);
    const extensions = join(directory, "extensions");
    const toolDir = join(directory, "tools");
    mkdirSync(toolDir);
    for (const name of ["a", "b", "c"]) {
      const pkg = join(extensions, name);
      mkdirSync(pkg, { recursive: true });
      writeFileSync(join(pkg, "package.json"), "{}");
    }
    writeFileSync(
      join(toolDir, "npm"),
      String.raw`#!/usr/bin/env node
const fs = require("node:fs");
const name = require("node:path").basename(process.cwd());
const phase = process.argv[2];
const log = process.env.SLK_EXTENSION_TEST_LOG;
fs.appendFileSync(log, name + " " + phase + "\n");
if (name === "a" && phase === "ci") {
  const timer = setInterval(() => {
    if (!fs.readFileSync(log, "utf8").includes("b ci")) return;
    clearInterval(timer);
    process.exitCode = Number(process.env.SLK_EXTENSION_TEST_FAILURE);
  }, 20);
}
if (name === "b" && phase === "ci") setTimeout(() => {}, 450);
`,
      { mode: 0o755 },
    );
    const script = join(root, "src/directus/cli/scripts/buildExtensions.ts");
    function run(failure: number) {
      const log = join(directory, `stages-${failure}`);
      const result = spawnSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          `import { buildExtensions } from ${JSON.stringify(pathToFileURL(script).href)};
        await buildExtensions(process.argv[1], 2);`,
          extensions,
        ],
        {
          encoding: "utf8",
          env: {
            ...process.env,
            PATH: `${toolDir}:${process.env.PATH}`,
            SLK_EXTENSION_TEST_LOG: log,
            SLK_EXTENSION_TEST_FAILURE: String(failure),
          },
          timeout: 5000,
        },
      );
      assert.ok(existsSync(log), result.stderr);
      return { result, stages: readFileSync(log, "utf8").trim().split("\n") };
    }
    const passed = run(0);
    assert.equal(passed.result.status, 0, passed.result.stderr);
    for (const name of ["a", "b", "c"])
      assert.deepEqual(
        passed.stages.filter((stage) => stage.startsWith(name)),
        [`${name} ci`, `${name} run`, `${name} prune`],
      );
    const failed = run(7);
    assert.equal(failed.result.status, 1, failed.result.stderr);
    assert.match(failed.result.stderr, /npm ci exited with 7/);
    assert.ok(failed.stages.includes("b prune"));
    assert.ok(!failed.stages.some((stage) => stage.startsWith("c")));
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
