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
const args = process.argv.slice(2);
if (args[0] === 'prebuilt') {
  // Report what reached the remote import through SSH stdin, decompressed.
  const chunks = [];
  process.stdin.on('data', (chunk) => chunks.push(chunk));
  process.stdin.on('end', () => {
    const body = require('node:zlib').gunzipSync(Buffer.concat(chunks)).toString();
    console.log(JSON.stringify({ cwd: process.cwd(), args, body }));
    process.exitCode = Number(process.env.SLK_TEST_REMOTE_STATUS || 0);
  });
} else {
  console.log(JSON.stringify({ cwd: process.cwd(), args }));
  process.exitCode = Number(process.env.SLK_TEST_REMOTE_STATUS || 0);
}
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
script=$4
shift 4
export HOME="$SLK_TEST_DEPLOY_HOME" SLK_TEST_SSH_USER=deploy
unset XDG_RUNTIME_DIR DBUS_SESSION_BUS_ADDRESS
cd "$HOME" || exit
# util-linux su passes the remaining arguments to the login shell after -c.
exec sh -c "$script" "$@"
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
if (env.SLK_TEST_SSH_UNREACHABLE === '1') process.exit(255);
process.exitCode = spawnSync("sh", ["-c", args.at(-1)], { stdio: "inherit", env }).status ?? 255;
`,
    { mode: 0o700 },
  );
  function cli(args: string[], remoteStatus = 0, sshUser = "deploy", extra: NodeJS.ProcessEnv = {}) {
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
        ...extra,
      },
      timeout: 10_000,
    });
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    return result;
  }
  const env = (sshUser: string): NodeJS.ProcessEnv => ({
    ...process.env,
    PATH: `${base}${delimiter}${process.env.PATH ?? ""}`,
    HOME: sshUser === "deploy" ? deployHome : base,
    XDG_RUNTIME_DIR: "",
    DBUS_SESSION_BUS_ADDRESS: "",
    SLK_TEST_DEPLOY_HOME: deployHome,
    SLK_TEST_SSH_ARGS: sshArgs,
    SLK_TEST_SSH_USER: sshUser,
  });
  return { base, checkout, config, defaultCheckout, stagingConfig, sshArgs, cli, env };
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

test(
  "staging deployment uses the staging alias, switches root to the deploy login shell and honors --remote",
  unixOnly,
  (t) => {
    const { checkout, config, defaultCheckout, stagingConfig, sshArgs, cli } = fixture(t);
    const result = cli(["deploy", "staging"], 0, "root");
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), {
      cwd: defaultCheckout,
      args: ["release", "update", stagingConfig, "--env", "production", "--target", "staging"],
    });
    const args: string[] = JSON.parse(readFileSync(sshArgs, "utf8"));
    assert.equal(args.at(-2), "staging", "The SSH alias decides the login user");
    assert.ok(args.includes("BatchMode=yes"));

    // A deploy login, an explicit alias, checkout and private config; --env is irrelevant for staging.
    const custom = cli(
      [
        "deploy",
        "staging",
        "--remote",
        "slk-staging",
        "--remote-dir",
        checkout,
        "--config",
        config,
        "-e",
        "production",
      ],
      0,
      "deploy",
    );
    assert.equal(custom.status, 0, custom.stderr);
    assert.deepEqual(JSON.parse(custom.stdout), {
      cwd: checkout,
      args: ["release", "update", config, "--env", "production", "--target", "staging"],
    });
    assert.equal(JSON.parse(readFileSync(sshArgs, "utf8")).at(-2), "slk-staging");

    const unreachable = cli(["deploy", "staging"], 0, "root", { SLK_TEST_SSH_UNREACHABLE: "1" });
    assert.equal(unreachable.status, 1);
    assert.match(unreachable.stderr, /could not reach "staging".*--remote <alias>/);

    rmSync(defaultCheckout, { recursive: true, force: true });
    const missingCheckout = cli(["deploy", "staging"], 0, "root");
    assert.equal(missingCheckout.status, 1);
    assert.match(missingCheckout.stderr, /stadt-land-klima/);
    assert.equal(missingCheckout.stdout, "");
  },
);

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
    [["deploy", "update", ...remote], /deploy update require --env production/],
    [["deploy", "staging", "--remote", "root@slk-staging"], /SSH host alias/],
    [["deploy", "staging", "--remote-dir", "checkout"], /absolute checkout path/],
    [["deploy", "staging", "--config", "staging.env"], /absolute path for the private config/],
    [["deploy", "staging", "--recover-from", "release-12345678"], /requires staging --local-build/],
    [["deploy", "staging", "--local-build", "--recover-from", "../release-12345678"], /requires staging --local-build/],
    [
      ["release", "update", "/private.env", ...production, "--recover-from", "release-12345678"],
      /requires a prebuilt staging/,
    ],
    [["deploy", "staging", "--no-backup"], /skip flags are unavailable/],
    [["deploy", "update", ...production, "--local-build"], /only available for staging/],
    [["release", "update", ...production, "--prebuilt", "a".repeat(40)], /--prebuilt needs/],
    [["release", "update", "/host.env", ...production, "--target", "staging", "--prebuilt", "abc"], /--prebuilt needs/],
    [["deploy", "update", ...production, ...remote, "--no-backup"], /skip flags are unavailable/],
  ];
  for (const [args, error] of cases) {
    const result = cli(args);
    assert.equal(result.status, 1, args.join(" "));
    assert.match(result.stderr, error);
    assert.equal(existsSync(sshArgs), false, args.join(" "));
  }
});

test("staging recovery forwards the checkpoint only with the prebuilt update", unixOnly, (t) => {
  const { defaultCheckout, stagingConfig, env } = fixture(t);
  const revision = "a".repeat(40);
  const module = JSON.stringify(new URL("./release-remote.ts", import.meta.url).href);
  const result = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `const {runStagingUpdate} = await import(${module});
     await runStagingUpdate({recoverFrom:"release-12345678"}, "${revision}");`,
    ],
    { encoding: "utf8", env: env("root"), timeout: 10_000 },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    cwd: defaultCheckout,
    args: [
      "release",
      "update",
      stagingConfig,
      "--env",
      "production",
      "--target",
      "staging",
      "--prebuilt",
      revision,
      "--recover-from",
      "release-12345678",
    ],
  });
});

test("prebuilt transfers stream compressed data to the deploy import over SSH stdin", unixOnly, (t) => {
  const { defaultCheckout, stagingConfig, sshArgs, env } = fixture(t);
  const revision = "b".repeat(40);
  const module = JSON.stringify(new URL("./release-prebuilt.ts", import.meta.url).href);
  // The transfer inherits its children's output, so run it in a separate process and inspect that.
  const run = (producerExpression: string, action: string) =>
    spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `const { streamToStaging, pipedProducer } = await import(${module});
await streamToStaging(${producerExpression}, "slk-staging", {}, "${action}", "${revision}");`,
      ],
      { encoding: "utf8", env: env("root"), timeout: 10_000 },
    );
  const transfer = (producer: string, action: string) =>
    run(`[process.execPath, ["-e", ${JSON.stringify(producer)}]]`, action);
  // Podman exports reopen /dev/stdout by path, which fails on the socket a Node child gets as stdout.
  const reopening = (script: string, action: string) =>
    run(`pipedProducer("sh", ["-c", ${JSON.stringify(script)}])`, action);
  const sent = transfer("process.stdout.write('prebuilt payload')", "import-images");
  assert.equal(sent.status, 0, sent.stderr);
  assert.deepEqual(JSON.parse(sent.stdout), {
    cwd: defaultCheckout,
    args: ["prebuilt", "import-images", stagingConfig, revision, "--env", "production"],
    body: "prebuilt payload",
  });
  const args: string[] = JSON.parse(readFileSync(sshArgs, "utf8"));
  assert.equal(args[0], "-T", "Transfers forward stdin; ordinary commands keep -n");
  assert.equal(args.at(-2), "slk-staging");

  const failed = transfer("process.stdout.write('partial'); process.exit(3)", "import-output");
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /output transfer failed \(local 3/);

  const reopened = reopening("printf 'volume payload' > /dev/stdout", "import-output");
  assert.equal(reopened.status, 0, reopened.stderr);
  assert.equal(JSON.parse(reopened.stdout).body, "volume payload");
  const reopenedFailure = reopening("printf partial > /dev/stdout; exit 3", "import-output");
  assert.match(reopenedFailure.stderr, /output transfer failed \(local 3/);
});
