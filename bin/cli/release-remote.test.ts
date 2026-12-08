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
  const deployHome = join(base, "deployment account");
  const defaultCheckout = join(deployHome, "stadt-land-klima");
  const stagingConfig = join(deployHome, ".config/slk/staging.env");
  const sshArgs = join(base, "ssh-args.json");
  for (const directory of [checkout, defaultCheckout]) {
    mkdirSync(join(directory, "bin"), { recursive: true });
    writeFileSync(
      join(directory, "bin/slk"),
      `#!/usr/bin/env node
if (process.env.SLK_TEST_SSH_USER !== 'deploy') process.exit(93);
if (process.env.XDG_RUNTIME_DIR || process.env.DBUS_SESSION_BUS_ADDRESS) process.exit(94);
console.log(JSON.stringify({ cwd: process.cwd(), args: process.argv.slice(2) }));
process.exitCode = Number(process.env.SLK_TEST_REMOTE_STATUS || 0);
`,
      { mode: 0o700 },
    );
  }
  writeFileSync(join(base, "id"), '#!/bin/sh\n[ "$1" = -un ] || exit 95\nprintf "%s\\n" "$SLK_TEST_SSH_USER"\n', {
    mode: 0o700,
  });
  writeFileSync(
    join(base, "runuser"),
    `#!/bin/sh
[ "$SLK_TEST_SSH_USER" = root ] && [ "$1" = -u ] && [ "$2" = deploy ] && [ "$3" = -- ] || exit 96
shift 3
export HOME="$SLK_TEST_DEPLOY_HOME" SLK_TEST_SSH_USER=deploy
exec "$@"
`,
    { mode: 0o700 },
  );
  writeFileSync(
    join(base, "su"),
    `#!/bin/sh
[ "$SLK_TEST_SSH_USER" = root ] && [ "$1" = - ] && [ "$2" = deploy ] && [ "$3" = -c ] || exit 96
export HOME="$SLK_TEST_DEPLOY_HOME" SLK_TEST_SSH_USER=deploy
unset XDG_RUNTIME_DIR DBUS_SESSION_BUS_ADDRESS
cd "$HOME" || exit
exec sh -c "$4"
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
const env = { ...process.env };
if (env.SLK_TEST_SSH_USER === 'root') {
  env.XDG_RUNTIME_DIR = '/run/user/0';
  env.DBUS_SESSION_BUS_ADDRESS = 'unix:path=/run/user/0/bus';
}
process.exitCode = spawnSync("sh", ["-c", args.at(-1)], { stdio: "inherit", env }).status ?? 255;
`,
    { mode: 0o700 },
  );
  function cli(args: string[], remoteStatus = 0, sshUser = "deploy") {
    const result = spawnSync(process.execPath, [join(root, "bin/slk"), ...args], {
      cwd: base,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${base}${delimiter}${process.env.PATH ?? ""}`,
        HOME: sshUser === "deploy" ? deployHome : base,
        XDG_RUNTIME_DIR: "",
        DBUS_SESSION_BUS_ADDRESS: "",
        SLK_TEST_DEPLOY_HOME: deployHome,
        SLK_TEST_REMOTE_STATUS: String(remoteStatus),
        SLK_TEST_SSH_ARGS: sshArgs,
        SLK_TEST_SSH_USER: sshUser,
      },
      timeout: 10_000,
    });
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    return result;
  }
  return { checkout, config, defaultCheckout, stagingConfig, sshArgs, cli };
}

test("release update honors a deploy SSH alias and passes literal remote paths", unixOnly, (t) => {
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
    "--",
    "slk-prod",
  ]);
});

test("deploy update switches a root SSH login to deploy and uses the default remote checkout", unixOnly, (t) => {
  const { defaultCheckout, cli } = fixture(t);
  const result = cli(["deploy", "update", "--env", "production", "--remote", "prod"], 23, "root");
  assert.equal(result.status, 23);
  assert.match(result.stderr, /ssh failed \(exit 23\)/);
  assert.deepEqual(JSON.parse(result.stdout), {
    cwd: defaultCheckout,
    args: ["release", "update", "--env", "production"],
  });
});

test("staging deployment uses root SSH and the deploy login shell", unixOnly, (t) => {
  const { defaultCheckout, stagingConfig, sshArgs, cli } = fixture(t);
  const result = cli(["deploy", "staging"], 0, "root");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    cwd: defaultCheckout,
    args: ["release", "update", stagingConfig, "--env", "production", "--target", "staging"],
  });
  const args: string[] = JSON.parse(readFileSync(sshArgs, "utf8"));
  assert.equal(args.at(-2), "root@staging");
  assert.ok(args.includes("BatchMode=yes"));

  rmSync(defaultCheckout, { recursive: true, force: true });
  const missingCheckout = cli(["deploy", "staging"], 0, "root");
  assert.equal(missingCheckout.status, 1);
  assert.match(missingCheckout.stderr, /stadt-land-klima/);
  assert.equal(missingCheckout.stdout, "");
});

test("release update rejects SSH logins outside the supported accounts", unixOnly, (t) => {
  const { cli } = fixture(t);
  const result = cli(["release", "update", "-e", "production", "--remote", "prod"], 0, "other");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /The SSH alias must log in as deploy or root/);
  assert.equal(result.stdout, "");
});

test("invalid remote release options fail before starting SSH or a local update", unixOnly, (t) => {
  const { checkout, sshArgs, cli } = fixture(t);
  const production = ["--env", "production"];
  const remote = ["--remote", "slk-prod", "--remote-dir", checkout];
  const cases: [string[], RegExp][] = [
    [["release", "update", ...remote], /require explicit --env production/],
    [["release", "update", ...production, ...remote.slice(2)], /Provide an SSH host alias/],
    [["release", "update", ...production, "--target", "staging"], /Provide the private staging host config/],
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
