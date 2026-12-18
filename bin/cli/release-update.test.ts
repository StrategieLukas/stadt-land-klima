import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileDigest, releasePayloads, verifyCheckpoint } from "./release-checkpoint.ts";
import { commandDigest, releaseBackupUnit, verifyRemoteCheckpoint } from "./release-cloud.ts";
import {
  stagingRecovery,
  releaseUpdateConfig,
  assertReleaseDisk,
  assertReleaseResources,
  releaseUpdateServiceArguments,
  releaseUnitJournalArguments,
  STAGING_LOCAL_BUILD_HINT,
  prepareReleaseRuntimes,
  releasePublicOrigin,
  checkReleaseRead,
  resolveReleaseRevision,
  restoreReleaseDatabase,
  updateApplicationRelease,
  type UpdateCommand,
} from "./release-update.ts";
import { run } from "./process.ts";

const counts = { municipalities: 138, elections: 6, content_translation_memory: 13960 };
function directory(t: TestContext) {
  const path = mkdtempSync(join(tmpdir(), "slk-release-update-"));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}
function checkpoint(path: string) {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  const lines = releasePayloads.map((name) => {
    const bytes = name === "database.before.json" ? JSON.stringify(counts) : `backup ${name}\n`;
    writeFileSync(join(path, name), bytes, { mode: 0o600 });
    return `${createHash("sha256").update(bytes).digest("hex")}  ${name}`;
  });
  writeFileSync(join(path, "backups.sha256"), lines.join("\n") + "\n", { mode: 0o600 });
}

test("automatic updates select one private production/legacy config and refuse ambiguity", (t) => {
  const home = directory(t);
  assert.throws(() => releaseUpdateConfig(home), /Select one/);
  const config = join(home, ".config/slk");
  mkdirSync(config, { recursive: true });
  writeFileSync(join(config, "future.env"), "private");
  assert.equal(releaseUpdateConfig(home), join(config, "future.env"));
  writeFileSync(join(config, "production.env"), "private");
  assert.throws(() => releaseUpdateConfig(home), /Select one/);
  assert.equal(releaseUpdateConfig(home, join(config, "production.env")), join(config, "production.env"));
});

test("low-memory production builds require real RAM/swap and disk headroom before starting", () => {
  assert.doesNotThrow(() => assertReleaseResources("MemAvailable: 2200000 kB\nSwapFree: 7500000 kB", 10 * 1024 ** 3));
  assert.throws(
    () => assertReleaseResources("MemAvailable: 2200000 kB\nSwapFree: 0 kB", 10 * 1024 ** 3),
    /RAM plus swap/,
  );
  assert.throws(() => assertReleaseResources("MemAvailable: 100000 kB\nSwapFree: 7500000 kB", 10 * 1024 ** 3), /RAM/);
  assert.throws(() => assertReleaseResources("MemAvailable: 6000000 kB\nSwapFree: 0 kB", 1024 ** 3), /8 GiB/);
  assert.throws(() => assertReleaseDisk(Number.NaN, 1), /1 GiB/);
  assert.doesNotThrow(() => assertReleaseDisk(2 * 1024 ** 3, 1));
  assert.throws(() => assertReleaseDisk(3 * 1024 ** 3, 6, STAGING_LOCAL_BUILD_HINT), /6 GiB.*--local-build/);
});

test("failed update units show their own journal lines only", () => {
  const args = releaseUnitJournalArguments("slk-release-update-slk-podman-staging-abc8a6d5");
  assert.deepEqual(args.slice(0, 3), ["--user", "--unit", "slk-release-update-slk-podman-staging-abc8a6d5"]);
  for (const unit of ["ssh.service", "slk-release-update-app-abc8a6d5 --since=-1y", "slk-release-update-app-ABC8A6D5"])
    assert.throws(() => releaseUnitJournalArguments(unit), /Invalid release update unit/);
});

test("release health checks reject maintenance HTML, empty catalogs and credential-bearing public origins", (t) => {
  const base = directory(t),
    env = join(base, "frontend.env");
  writeFileSync(env, "PUBLIC_URL=https://website.test/\n", { mode: 0o600 });
  assert.equal(releasePublicOrigin(base, { SLK_PODMAN_FRONTEND_ENV_FILE: env }), "https://website.test");
  for (const url of [
    "http://website.test",
    "https://user:private-canary@website.test",
    "https://website.test/?token=private-canary",
  ]) {
    writeFileSync(env, `PUBLIC_URL=${url}\n`);
    assert.throws(
      () => releasePublicOrigin(base, { SLK_PODMAN_FRONTEND_ENV_FILE: env }),
      (error: unknown) => error instanceof Error && !error.message.includes("private-canary"),
    );
  }
  assert.throws(() => checkReleaseRead("/api/public/site-layout", "<html>Maintenance</html>"), /non-JSON/);
  assert.throws(() => checkReleaseRead("/api/public/site-layout", JSON.stringify({ pages: [] })), /missing/);
  assert.throws(() => checkReleaseRead("/api/public/catalogs", "[]"), /missing/);
  assert.doesNotThrow(() => checkReleaseRead("/api/public/wahlcheck", "[]"));
});

test("release backup service arguments cannot select arbitrary units or shell commands", () => {
  assert.equal(releaseBackupUnit("release-12345678"), "slk-release-backup.service");
  for (const tag of ["../etc/passwd", "release-1234", "release-abcdef12.service ssh.service", "release-$(id)"])
    assert.throws(() => releaseBackupUnit(tag));
});

test("the updater survives SSH disconnects without killing application monitors or exporting credentials", () => {
  const args = releaseUpdateServiceArguments(
    "fixture",
    "app",
    "/run/user/1000/app.lock",
    "/private/host.env",
    { PATH: "/usr/bin", PRIVATE_SECRET: "private-canary" },
    true,
    "production",
  );
  assert(args.includes("--property=KillMode=process"));
  assert(args.includes("--wait") && args.includes("--collect"));
  assert(!args.includes("--pipe"));
  assert(args.includes("--close"));
  assert(args.includes("aa-exec") && args.includes("slk-rootless"));
  assert(!args.join(" ").includes("private-canary"));
});

test(
  "cloud verification reads back every exact payload and refuses tampering, incomplete manifests and links",
  { skip: process.platform === "win32" },
  async (t) => {
    const path = join(directory(t), "checkpoint");
    checkpoint(path);
    const owner = process.getuid!();
    const read: string[] = [];
    const digest = await verifyRemoteCheckpoint(path, owner, "a".repeat(64), async (file) => {
      read.push(file);
      return fileDigest(file);
    });
    assert.equal(read.length, releasePayloads.length + 1);
    assert.equal(digest, await fileDigest(join(path, "backups.sha256")));
    await assert.rejects(
      verifyRemoteCheckpoint(path, owner, "a".repeat(64), async () => "0".repeat(64)),
      /Off-host/,
    );
    writeFileSync(join(path, "database.before.dump"), "tampered");
    await assert.rejects(verifyCheckpoint(path, owner), /checksum/);
    checkpoint(path);
    writeFileSync(join(path, "backups.sha256"), "0".repeat(64) + "  ../../outside\n");
    await assert.rejects(verifyCheckpoint(path, owner), /manifest/);
    checkpoint(path);
    rmSync(join(path, "database.before.dump"));
    symlinkSync(join(path, "source.before.tar.gz"), join(path, "database.before.dump"));
    await assert.rejects(verifyCheckpoint(path, owner), /private regular/);
    rmSync(join(path, "database.before.dump"));
    checkpoint(path);
    chmodSync(join(path, "database.before.dump"), 0o644);
    await assert.rejects(verifyCheckpoint(path, owner), /private regular/);
  },
);

test("remote digest verification streams binary data and rejects a failed downloader", async () => {
  const bytes = Buffer.alloc(1024 * 1024, 0xff);
  assert.equal(
    await commandDigest(process.execPath, ["-e", "process.stdout.write(Buffer.alloc(1024*1024,255))"], process.env),
    createHash("sha256").update(bytes).digest("hex"),
  );
  await assert.rejects(
    commandDigest(process.execPath, ["-e", "process.stdout.write('partial');process.exit(7)"], process.env),
    /verification failed/,
  );
});

test("restore verification uses only a random temporary database and always cleans it up", async (t) => {
  const path = directory(t);
  checkpoint(path);
  for (const failure of ["", "restore", "counts"]) {
    const calls: string[][] = [];
    const execute: UpdateCommand = async (_program, args) => {
      calls.push(args);
      if (failure === "restore" && args.some((s) => s.includes("exec pg_restore"))) throw new Error("restore failed");
      return args.includes("slk-query")
        ? JSON.stringify(failure === "counts" ? { ...counts, content_translation_memory: 0 } : counts)
        : "";
    };
    const result = restoreReleaseDatabase(path, "c".repeat(64), execute);
    if (failure) await assert.rejects(result);
    else await result;
    const created = calls.find((args) => args.some((s) => s.includes("exec createdb")))!.at(-1)!;
    assert.match(created, /^slk_release_verify_[a-f0-9]{32}$/);
    assert.equal(calls.at(-1)!.at(-1), created);
    assert.ok(calls.at(-1)!.some((s) => s.includes("dropdb") && s.includes("--force")));
    assert.ok(
      calls
        .find((args) => args.some((s) => s.includes("exec pg_restore")))!
        .some((s) => s.includes("--no-owner --no-privileges --exit-on-error")),
    );
  }
});

function repository(t: TestContext, preserve = true) {
  const base = directory(t),
    repo = join(base, "repository"),
    remote = join(base, "origin.git");
  mkdirSync(repo);
  mkdirSync(join(base, "hooks"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "--quiet", "--initial-branch=main");
  git("config", "user.name", "Release Test");
  git("config", "user.email", "release@example.invalid");
  git("config", "commit.gpgsign", "false");
  git("config", "core.hooksPath", join(base, "hooks"));
  const commit = (message: string) => {
    git("add", ".");
    git("commit", "--quiet", "-m", message);
    return git("rev-parse", "HEAD");
  };
  writeFileSync(join(repo, "base.txt"), "baseline");
  writeFileSync(join(repo, ".node-version"), process.versions.node + "\n");
  for (const folder of ["podman/environment", "podman/directus", "podman/frontend", "podman/maintenance", "caddy"]) {
    mkdirSync(join(repo, folder), { recursive: true });
    writeFileSync(
      join(repo, folder, "Containerfile"),
      folder === "podman/maintenance" ? "FROM localhost/slk-caddy:2.11.9\n" : "FROM runtime\n",
    );
  }
  const initial = commit("Baseline");
  git("switch", "--quiet", "-c", "deployed");
  writeFileSync(join(repo, "mail-fix.txt"), "production fixes");
  const active = commit("Production fixes");
  git("switch", "--quiet", "main");
  if (preserve) {
    git("merge", "--squash", "deployed");
    commit("Squashed production fixes");
  }
  writeFileSync(join(repo, "new-feature.txt"), "main update");
  const target = commit("Latest main");
  execFileSync("git", ["init", "--bare", "--quiet", remote]);
  git("remote", "add", "origin", remote);
  git("push", "--quiet", "origin", "main");
  git("switch", "--quiet", "--detach", target);
  writeFileSync(join(repo, "staging-only.txt"), "pending promotion");
  const staging = commit("Latest staging");
  git("push", "--quiet", "origin", "HEAD:refs/heads/staging");
  git("switch", "--quiet", "--detach", active);
  return { base, repo, remote, git, commit, initial, active, target, staging };
}

test("main resolution accepts squashed updates, rejects stale main and refuses dirty worktrees", async (t) => {
  const f = repository(t);
  const execute: UpdateCommand = (tool, args, options) => run(tool, args, { ...options, cwd: f.repo, capture: true });
  assert.equal(await resolveReleaseRevision(f.repo, "production", f.active, execute), f.target);
  assert.equal(
    f.git("rev-parse", "HEAD"),
    f.active,
    "Fetch/preflight must not switch the live source before its checkpoint",
  );
  writeFileSync(join(f.repo, "uncommitted.txt"), "preserve this");
  await assert.rejects(resolveReleaseRevision(f.repo, "production", f.active, execute), /working-tree/);
  const missing = repository(t, false);
  missing.git("push", "--force", "origin", `${missing.initial}:main`);
  await assert.rejects(
    resolveReleaseRevision(missing.repo, "production", missing.active, (tool, args, options) =>
      run(tool, args, { ...options, cwd: missing.repo, capture: true }),
    ),
    /behind the deployed/,
  );
});

test("staging resolves its own branch and refuses a missing remote even when a cached ref and main exist", async (t) => {
  const f = repository(t);
  const execute: UpdateCommand = (tool, args, options) => run(tool, args, { ...options, cwd: f.repo, capture: true });
  assert.equal(await resolveReleaseRevision(f.repo, "staging", f.active, execute), f.staging);
  execFileSync("git", ["--git-dir", f.remote, "update-ref", "-d", "refs/heads/staging"]);
  assert.equal(f.git("rev-parse", "origin/staging"), f.staging);
  await assert.rejects(resolveReleaseRevision(f.repo, "staging", f.active, execute), /git failed/);
  assert.equal(f.git("rev-parse", "HEAD"), f.active);
});

test("unchanged runtime inputs skip rebuilding; shared runtime changes invalidate their dependants", async (t) => {
  const f = repository(t),
    labels = new Map<string, string>();
  let builds = 0;
  const execute: UpdateCommand = async (tool, args, options) => {
    if (tool === "git") return run(tool, args, { ...options, cwd: f.repo, capture: true });
    if (args.includes("inspect")) return labels.get(args[args.indexOf("inspect") + 1]!) ?? "";
    if (args.includes("build")) {
      builds++;
      labels.set(args[args.indexOf("-t") + 1]!, args[args.indexOf("--label") + 1]!.split("=")[1]!);
    }
    return "";
  };
  await prepareReleaseRuntimes(f.repo, execute);
  assert.equal(builds, 4);
  await prepareReleaseRuntimes(f.repo, execute);
  assert.equal(builds, 4);
  writeFileSync(join(f.repo, "podman/environment/Containerfile"), "changed shared runtime");
  await prepareReleaseRuntimes(f.repo, execute);
  assert.equal(builds, 8);
});

test(
  "automatic releases require verified backups on production, skip them on staging, and roll back failed reads",
  { skip: process.platform === "win32" },
  async (t) => {
    for (const [deployment, failure] of [
      ["production", ""],
      ["staging", ""],
      ["staging", "health"],
      ["production", "backup-service"],
      ["production", "cloud"],
      ["production", "stage"],
      ["production", "health"],
      ["production", "maintenance"],
    ] as const) {
      const f = repository(t),
        home = join(f.base, "home");
      mkdirSync(home);
      writeFileSync(join(home, "frontend.env"), "PUBLIC_URL=https://website.test\nPRIVATE_SECRET=private-canary\n", {
        mode: 0o600,
      });
      const branch = deployment === "staging" ? "staging" : "main";
      const target = deployment === "staging" ? f.staging : f.target;
      const previous = `release-${f.active.slice(0, 8)}`,
        tag = `release-${target.slice(0, 12)}`,
        state = join(home, ".local/state/slk-releases", tag);
      const calls: { tool: string; args: string[] }[] = [];
      let activated = false;
      const execute: UpdateCommand = async (tool, args, options) => {
        calls.push({ tool, args });
        if (tool === "git") return run(tool, args, { ...options, cwd: f.repo, capture: true });
        if (tool === "systemctl")
          return deployment === "staging" || failure === "backup-service" ? "not-found" : "loaded";
        if (tool === process.execPath) {
          const action = args[2];
          if (action === "backup") checkpoint(state);
          if (action === "stage") {
            mkdirSync(state, { recursive: true, mode: 0o700 });
            if (failure === "stage") throw new Error("stage failed");
          }
          if (action === "activate") activated = true;
          if (action === "rollback") activated = false;
        }
        if (tool === "sudo" && args[1] !== "-l") {
          if (failure === "cloud") throw new Error("cloud failed");
          writeFileSync(
            join(state, "backup.offhost.json"),
            JSON.stringify({
              tag,
              snapshot: "a".repeat(64),
              manifest: await fileDigest(join(state, "backups.sha256")),
            }),
            { mode: 0o600 },
          );
        }
        if (tool === "df") return `Avail\n${20 * 1024 ** 3}`;
        if (tool === "podman") {
          if (args[1] === "info") return "/store";
          if (args[1] === "inspect") return activated ? target : f.active;
          if (args[1] === "ps") return "c".repeat(64);
          if (args.includes("slk-query")) return JSON.stringify(counts);
        }
        if (tool === "curl" && failure === "health") throw new Error("health failed");
        if (tool === "curl")
          return (
            (failure === "maintenance"
              ? "<html>Maintenance</html>"
              : args.at(-1)?.endsWith("/site-layout")
                ? JSON.stringify({ pages: [{}] })
                : "[{}]") + "\n200"
          );
        return "";
      };
      const promise = updateApplicationRelease(
        {
          repository: f.repo,
          home,
          config: join(home, "host.env"),
          deployment,
          environment: {
            SLK_PODMAN_PROJECT: "fixture",
            SLK_DEPLOYMENT_TARGET: deployment,
            SLK_PODMAN_TAG: previous,
            SLK_PODMAN_FRONTEND_ENV_FILE: join(home, "frontend.env"),
          },
        },
        execute,
      );
      if (failure === "backup-service") {
        await assert.rejects(promise, /Install the reviewed host maintenance configuration/);
        assert.equal(f.git("rev-parse", "HEAD"), f.active);
        assert.equal(
          calls.some((call) => call.tool === process.execPath),
          false,
        );
        continue;
      }
      if (failure) await assert.rejects(promise);
      else await promise;
      const actions = calls.filter((c) => c.tool === process.execPath && c.args[0] === "bin/slk").map((c) => c.args[2]);
      const retention = calls.filter((c) => c.tool === process.execPath && c.args[0] === "bin/cli/image-retention.ts");
      // Staging prunes abandoned attempts before building and again after a verified update.
      assert.equal(retention.length, deployment === "staging" ? (failure ? 1 : 2) : 0);
      if (retention[0]) assert.deepEqual(retention[0].args.slice(-2), ["--active", previous]);
      const backup = deployment === "production" ? ["backup"] : [];
      const deploymentActions =
        failure === "cloud"
          ? []
          : failure === "stage"
            ? ["stage"]
            : failure === "health" || failure === "maintenance"
              ? ["stage", "activate", "rollback"]
              : ["stage", "activate"];
      assert.deepEqual(actions, [...backup, ...deploymentActions]);
      assert.equal(existsSync(join(state, "backup.verified")), deployment === "production" && failure !== "cloud");
      if (deployment === "staging")
        assert.ok(calls.every(({ tool, args }) => tool !== "systemctl" && tool !== "sudo" && !args.includes("-i")));
      assert.equal(existsSync(join(state, "update.ok")), !failure);
      if (failure !== "cloud") {
        assert.equal(f.git("branch", "--show-current"), branch);
        assert.equal(f.git("rev-parse", "--abbrev-ref", "@{upstream}"), `origin/${branch}`);
        assert.equal(f.git("rev-parse", "main"), f.target);
        assert.equal(f.git("rev-parse", "HEAD"), target);
        const cloud = calls.findIndex((c) => c.tool === "sudo" && c.args[1] !== "-l");
        const switched = calls.findIndex((c) => c.tool === "git" && c.args[0] === "switch");
        assert(switched >= 0);
        if (deployment === "production") assert(cloud >= 0 && cloud < switched);
      }
      assert.equal(activated, !failure);
      assert.equal(
        calls.some((c) => c.args.includes("stop") || c.args.includes("restart")),
        false,
      );
      assert.equal(
        calls.some((c) => c.tool === "podman" && c.args.includes("podman/database/Containerfile")),
        false,
      );
    }
  },
);

test(
  "prebuilt staging releases stage transferred images and output without building them on the host",
  { skip: process.platform === "win32" },
  async (t) => {
    for (const scenario of ["success", "recovery", "moved-staging", "unlabelled", "low-disk", "production"] as const) {
      const f = repository(t),
        home = join(f.base, "home");
      mkdirSync(home);
      writeFileSync(join(home, "frontend.env"), "PUBLIC_URL=https://website.test\n", { mode: 0o600 });
      const deployment = scenario === "production" ? "production" : "staging";
      const previous = `release-${f.active.slice(0, 8)}`,
        tag = `release-${f.staging.slice(0, 12)}`,
        prebuilt = scenario === "moved-staging" ? f.target : f.staging;
      const failed = "release-" + f.target.slice(0, 12);
      if (scenario === "recovery") {
        const previousState = join(home, ".local/state/slk-releases", failed);
        recoveryCheckpoint(previousState, f.target);
      }
      const calls: { tool: string; args: string[]; env?: NodeJS.ProcessEnv | undefined }[] = [];
      let activated = false;
      const execute: UpdateCommand = async (tool, args, options) => {
        calls.push({ tool, args, env: options?.env });
        if (tool === "git") return run(tool, args, { ...options, cwd: f.repo, capture: true });
        if (tool === process.execPath && args[0] === "bin/slk") {
          if (args[2] === "stage-prebuilt")
            mkdirSync(join(home, ".local/state/slk-releases", tag), { recursive: true });
          if (args[2] === "activate") activated = true;
        }
        if (tool === "df") return `Avail\n${(scenario === "low-disk" ? 0.5 : 2) * 1024 ** 3}`;
        if (tool === "podman") {
          if (args[1] === "info") return "/store";
          if (scenario === "recovery") {
            if (args[1] === "inspect" && args[2] === "fixture_maintenance_1")
              return "true localhost/slk-podman-maintenance:" + failed;
            if (args[1] === "inspect" && args[2] === "fixture_frontend_1" && !activated)
              throw new Error("Missing frontend");
            if (args[1] === "image" && args[3]?.endsWith(":" + previous)) return f.active;
          }
          if (args[1] === "inspect") return activated ? f.staging : f.active;
          if (args[1] === "image" && args[2] === "inspect")
            return args[3]!.endsWith(`:prebuilt-${f.staging}`) && scenario !== "unlabelled" ? f.staging : "";
        }
        if (tool === "curl")
          return (args.at(-1)?.endsWith("/site-layout") ? JSON.stringify({ pages: [{}] }) : "[{}]") + "\n200";
        return "";
      };
      const promise = updateApplicationRelease(
        {
          repository: f.repo,
          home,
          config: join(home, "host.env"),
          deployment,
          prebuilt,
          recoverFrom: scenario === "recovery" ? failed : undefined,
          environment: {
            SLK_PODMAN_PROJECT: "fixture",
            SLK_DEPLOYMENT_TARGET: deployment,
            SLK_PODMAN_TAG: previous,
            SLK_PODMAN_FRONTEND_ENV_FILE: join(home, "frontend.env"),
          },
        },
        execute,
      );
      const builds = () => calls.filter((c) => c.tool === "podman" && c.args.includes("build"));
      if (scenario === "production") {
        await assert.rejects(promise, /limited to staging/);
        assert.equal(calls.length, 0);
        continue;
      }
      if (scenario === "moved-staging") {
        await assert.rejects(promise, /origin\/staging changed/);
        assert.equal(f.git("rev-parse", "HEAD"), f.active, "A stale transfer never switches the live checkout");
        continue;
      }
      if (scenario === "low-disk") {
        await assert.rejects(promise, /Free at least 1 GiB/);
        assert.equal(builds().length, 0);
        continue;
      }
      if (scenario === "unlabelled") {
        await assert.rejects(promise, /do not identify origin\/staging/);
        assert.equal(activated, false);
      } else await promise;
      const actions = calls.filter((c) => c.tool === process.execPath && c.args[0] === "bin/slk").map((c) => c.args[2]);
      assert.deepEqual(actions, scenario !== "unlabelled" ? ["stage-prebuilt", "activate"] : []);
      // Only the small maintenance prerequisites may be built on the host.
      for (const build of builds())
        assert.match(build.args.join(" "), /slk-runtime-env:local|slk-caddy:/, "Application runtimes are not rebuilt");
      const retention = calls.find((c) => c.args[0] === "bin/cli/image-retention.ts")!;
      assert.deepEqual(retention.args.slice(-4), ["--active", previous, "--keep", `prebuilt-${f.staging}`]);
      const cleaned = calls.filter((c) => c.tool === "podman").map((c) => c.args.slice(1).join(" "));
      const prebuiltName = `localhost/slk-podman-frontend:prebuilt-${f.staging}`;
      assert.ok(cleaned.includes(`image untag ${prebuiltName} ${prebuiltName}`), "Only the prebuilt name is removed");
      assert.ok(cleaned.includes(`volume rm fixture_frontend-output_prebuilt-${f.staging.slice(0, 12)}`));
      if (scenario === "recovery") {
        const state = join(home, ".local/state/slk-releases", tag);
        assert.equal(readFileSync(join(state, "recovery.from"), "utf8"), failed);
        assert.equal(readFileSync(join(state, "homepage.before.json"), "utf8"), '{"id":"homepage"}');
        assert.equal(readFileSync(join(state, "blocks.before.json"), "utf8"), '{"blocks":[]}');
        assert.ok(activated);
      }
      if (scenario === "success") {
        for (const service of ["directus", "frontend"])
          assert.ok(
            cleaned.includes(
              `tag localhost/slk-podman-${service}:prebuilt-${f.staging} localhost/slk-podman-${service}:${tag}`,
            ),
          );
        const copy = calls.find((c) => c.tool === "bash")!;
        assert.deepEqual(copy.args.slice(-2), [
          `fixture_frontend-output_prebuilt-${f.staging.slice(0, 12)}`,
          `fixture_frontend-output_${tag.slice(8)}`,
        ]);
        const stage = calls.find((c) => c.args[2] === "stage-prebuilt")!;
        assert.equal(stage.env?.SLK_RELEASE_PREBUILT_OUTPUT, "1");
        assert.equal(f.git("branch", "--show-current"), "staging");
        assert.equal(f.git("rev-parse", "--abbrev-ref", "@{upstream}"), "origin/staging");
        assert.equal(f.git("rev-parse", "HEAD"), f.staging);
      }
    }
  },
);

function recoveryCheckpoint(state: string, revision: string) {
  mkdirSync(state, { recursive: true, mode: 0o700 });
  for (const [name, value] of Object.entries({
    "stage.ok": "",
    revision: revision,
    "homepage.before.json": '{"id":"homepage"}',
    "blocks.before.json": '{"blocks":[]}',
  }))
    writeFileSync(join(state, name), value, { mode: 0o600 });
}

test(
  "recovery requires failed staging maintenance, no frontend and trustworthy private snapshots",
  { skip: process.platform === "win32" },
  async (t) => {
    const home = directory(t),
      failed = "release-abcdef12",
      previous = "release-12345678";
    const state = join(home, ".local/state/slk-releases", failed);
    recoveryCheckpoint(state, "abcdef12" + "a".repeat(32));
    const check = (frontend = "", maintenance = "true localhost/slk-podman-maintenance:" + failed) =>
      stagingRecovery(home, "fixture", previous, failed, async (_, args) =>
        args[1] === "ps" ? frontend : maintenance,
      );
    await assert.rejects(check("running"), /frontend container/);
    await assert.rejects(check("", "false"), /not serving maintenance/);
    for (const name of ["rollback.ok", "activate.ok", "update.ok", "import.started"]) {
      writeFileSync(join(state, name), "");
      await assert.rejects(check(), /incomplete/);
      rmSync(join(state, name));
    }
    chmodSync(join(state, "blocks.before.json"), 0o644);
    await assert.rejects(check(), /private/);
    assert.throws(
      () =>
        releaseUpdateServiceArguments(
          "test",
          "project",
          "lock",
          "config",
          {},
          false,
          "production",
          "a".repeat(40),
          failed,
        ),
      /Recovery/,
    );
  },
);
