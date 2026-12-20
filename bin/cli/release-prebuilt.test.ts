import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  checkoutBuildSource,
  frontendBuildArguments,
  localBuildEnvironment,
  PREBUILT_IMAGE_IMPORT_DISK_GIB,
} from "./release-prebuilt.ts";
import { assertReleaseDisk } from "./release-update.ts";

const builder = {
  image: `localhost/slk-podman-frontend:prebuilt-${"a".repeat(40)}`,
  entrypoint: ["/usr/local/bin/slk-env"],
  command: ["/bin/sh", "-ec", "npm ci; npm run build; cp -a .output/. /release/"],
  environment: { NODE_ENV: "production", NODE_OPTIONS: "--max-old-space-size=3072" },
  user: "1000:1000",
  userns_mode: "keep-id:uid=1000,gid=1000",
  mem_limit: "4G",
  memswap_limit: "8G",
  tmpfs: ["/tmp:rw,nosuid,nodev,noexec,size=256m,mode=1777"],
  volumes: ["frontend-output:/release:U"],
};

test("local staging builds allow native bundler memory and preserve explicit operator limits", () => {
  const inherited = { PATH: "/usr/bin" };
  assert.deepEqual(localBuildEnvironment(inherited), { ...inherited, SLK_FRONTEND_BUILD_MEMORY_LIMIT: "6G" });
  assert.deepEqual(inherited, { PATH: "/usr/bin" });
  for (const limits of [
    { SLK_FRONTEND_BUILD_MEMORY_LIMIT: "4G" },
    { SLK_FRONTEND_BUILD_SWAP_LIMIT: "5G" },
    { SLK_FRONTEND_BUILD_MEMORY_LIMIT: "5G", SLK_FRONTEND_BUILD_SWAP_LIMIT: "7G" },
  ])
    assert.deepEqual(localBuildEnvironment(limits), limits);
});

test("the local frontend build mirrors the rendered Compose builder with hardened, private-config-free settings", () => {
  const args = frontendBuildArguments(builder, "slk-prebuild_frontend-output_aaaaaaaaaaaa");
  const value = (flag: string) => args[args.indexOf(flag) + 1];
  assert.equal(value("--volume"), "slk-prebuild_frontend-output_aaaaaaaaaaaa:/release:U");
  assert.equal(value("--cap-drop"), "ALL");
  assert.equal(value("--security-opt"), "no-new-privileges");
  assert.equal(value("--userns"), "keep-id:uid=1000,gid=1000");
  assert.equal(value("--memory"), "4G");
  assert.equal(value("--memory-swap"), "8G");
  assert.equal(value("--entrypoint"), JSON.stringify(["/usr/local/bin/slk-env"]));
  assert.ok(args.includes("--pull=never"), "Never pull a substitute for the freshly built image");
  assert.deepEqual(args.slice(-4), [builder.image, ...builder.command]);
  assert.ok(!args.some((arg) => /env-file|SECRET|\.env/.test(arg)), "No private environment reaches the build");
});

test("the local frontend build refuses unexpected mounts instead of exposing host paths", () => {
  for (const volumes of [
    ["./src:/frontend"],
    ["frontend-output:/frontend/.output:ro,U"],
    ["frontend-output:/release:U", "uploads:/uploads"],
    [],
  ])
    assert.throws(() => frontendBuildArguments({ ...builder, volumes }, "volume"), /mount|exactly one/);
  assert.throws(() => frontendBuildArguments({ ...builder, user: undefined }, "volume"), /Incomplete/);
});

test("staging image imports require at least 3 GiB free", () => {
  const minimum = 3 * 1024 ** 3;
  assert.throws(() => assertReleaseDisk(minimum - 1, PREBUILT_IMAGE_IMPORT_DISK_GIB), /3 GiB/);
  assert.doesNotThrow(() => assertReleaseDisk(minimum, PREBUILT_IMAGE_IMPORT_DISK_GIB));
  assert.doesNotThrow(() => assertReleaseDisk(3.3 * 1024 ** 3, PREBUILT_IMAGE_IMPORT_DISK_GIB));
});

test("the build source keeps readable file modes although the CLI runs with umask 077", async (t) => {
  const base = mkdtempSync(join(tmpdir(), "slk-prebuild-test-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const repository = join(base, "repository");
  mkdirSync(join(repository, "patches"), { recursive: true });
  writeFileSync(join(repository, "patches", "test-runtime.ts"), "export {};\n");
  const git = (args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], {
      cwd: repository,
      encoding: "utf8",
    }).trim();
  git(["init", "-q"]);
  git(["add", "."]);
  git(["commit", "-qm", "fixture"]);
  const previous = process.umask(0o077);
  try {
    await checkoutBuildSource(repository, join(base, "source"), git(["rev-parse", "HEAD"]));
    assert.equal(process.umask(), 0o077, "the CLI umask is restored");
  } finally {
    process.umask(previous);
  }
  assert.equal(statSync(join(base, "source", "patches", "test-runtime.ts")).mode & 0o777, 0o644);
  assert.equal(statSync(join(base, "source", "patches")).mode & 0o777, 0o755);
});
