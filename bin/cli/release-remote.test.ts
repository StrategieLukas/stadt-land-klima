import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test, type TestContext } from "node:test";
import { root } from "./process.ts";

const unixOnly = { skip: process.platform === "win32" };

function fixture(t: TestContext) {
  const base = mkdtempSync(join(realpathSync(tmpdir()), "slk-release-ssh-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const checkout = join(base, "host's checkout $(exit 91)");
  const config = join(base, "host's config $(exit 92).env");
  const sshArgs = join(base, "ssh-args.json");
  mkdirSync(join(checkout, "bin"), { recursive: true });
  writeFileSync(
    join(checkout, "bin/slk"),
    `#!/usr/bin/env node
console.log(JSON.stringify({ cwd: process.cwd(), args: process.argv.slice(2) }));
process.exitCode = Number(process.env.SLK_TEST_REMOTE_STATUS || 0);
`,
    { mode: 0o700 },
  );
  writeFileSync(
    join(base, "ssh"),
    `#!/usr/bin/env node
const { writeFileSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const args = process.argv.slice(2);
writeFileSync(process.env.SLK_TEST_SSH_ARGS, JSON.stringify(args));
process.exitCode = spawnSync("sh", ["-c", args.at(-1)], { stdio: "inherit" }).status ?? 255;
`,
    { mode: 0o700 },
  );
  function cli(args: string[], remoteStatus = 0) {
    const result = spawnSync(process.execPath, [join(root, "bin/slk"), ...args], {
      cwd: base,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${base}${delimiter}${process.env.PATH ?? ""}`,
        SLK_TEST_REMOTE_STATUS: String(remoteStatus),
        SLK_TEST_SSH_ARGS: sshArgs,
      },
      timeout: 10_000,
    });
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    return result;
  }
  return { checkout, config, sshArgs, cli };
}

test("release update runs the host updater over SSH as deploy with literal remote paths", unixOnly, (t) => {
  const { checkout, config, sshArgs, cli } = fixture(t);
  const result = cli([
    "release",
    "--remote",
    "slk-prod",
    "update",
    config,
    "--remote-dir",
    checkout,
    "-e",
    "production",
  ]);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    cwd: checkout,
    args: ["release", "update", "--env", "production", config],
  });
  const args: string[] = JSON.parse(readFileSync(sshArgs, "utf8"));
  assert.deepEqual(args.slice(0, -1), [
    "-nT",
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=10",
    "-o",
    "ForwardAgent=no",
    "-l",
    "deploy",
    "--",
    "slk-prod",
  ]);
});

test("deploy update forwards the SSH updater exit status and leaves config discovery on the host", unixOnly, (t) => {
  const { checkout, cli } = fixture(t);
  const result = cli(["deploy", "update", "--env", "production", "--remote", "slk-prod", "--remote-dir", checkout], 23);
  assert.equal(result.status, 23);
  assert.match(result.stderr, /ssh failed \(exit 23\)/);
  assert.deepEqual(JSON.parse(result.stdout), { cwd: checkout, args: ["release", "update", "--env", "production"] });
});

test("invalid remote release options fail before starting SSH or a local update", unixOnly, (t) => {
  const { checkout, sshArgs, cli } = fixture(t);
  const production = ["--env", "production"];
  const remote = ["--remote", "slk-prod", "--remote-dir", checkout];
  const cases: [string[], RegExp][] = [
    [["release", "update", ...remote], /require explicit --env production/],
    [["release", "update", ...production, ...remote.slice(0, 2)], /absolute checkout path/],
    [["release", "update", ...production, ...remote.slice(2)], /Provide an SSH host alias/],
    [["release", "update", ...production, "--remote=-oProxyCommand=bad", ...remote.slice(2)], /SSH host alias/],
    [["release", "update", ...production, "--remote", "root@slk-prod", ...remote.slice(2)], /SSH host alias/],
    [["release", "update", ...production, ...remote.slice(0, 2), "--remote-dir", "checkout"], /absolute checkout path/],
    [["release", "update", "host.env", ...production, ...remote], /absolute path for the private config/],
    [["release", "stage", "/host.env", "new", "previous", ...production, ...remote], /available for release update/],
    [["deploy", "update", ...remote], /require update --env production/],
    [["deploy", "staging", ...production, ...remote], /require update --env production/],
    [["deploy", "update", ...production, ...remote, "--no-backup"], /skip flags are unavailable/],
  ];
  for (const [args, error] of cases) {
    const result = cli(args);
    assert.equal(result.status, 1, args.join(" "));
    assert.match(result.stderr, error);
    assert.equal(existsSync(sshArgs), false, args.join(" "));
  }
});
