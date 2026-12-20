/**
 * Staging-only releases built on a workstation from a clean origin/staging worktree.
 * The host still checks out the same origin/staging revision, verifies the image
 * labels and output fingerprint, and activates through the guarded release workflow.
 */
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, rmSync, statfsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { createGzip } from "node:zlib";
import yaml from "yaml";
import { confinedPodman } from "./image-retention.ts";
import { hostEnvironment } from "./host-environment.ts";
import { run, root, type RunOptions } from "./process.ts";
import {
  DEFAULT_STAGING_ALIAS,
  checkRemoteOptions,
  runStagingUpdate,
  sshArguments,
  stagingCommand,
  unreachable,
  type RemoteOptions,
} from "./release-remote.ts";
import {
  assertReleaseDisk,
  fetchReleaseRevision,
  prebuiltOutputVolume,
  prebuiltServices,
  prepareReleaseRuntimes,
  type UpdateCommand,
} from "./release-update.ts";

const revisionPattern = /^[a-f0-9]{40}$/;
export type PrebuiltImport = "import-images" | "import-output";
/**
 * Space needed before loading: `podman load` first writes the uncompressed archive (~2 GiB for the Directus and
 * frontend images) to the temporary directory on the same disk, then extracts the layers alongside it.
 * This is an admission threshold. The peak depends on which layers are already in the store.
 */
export const PREBUILT_IMAGE_IMPORT_DISK_GIB = 3;
export const PREBUILT_OUTPUT_IMPORT_DISK_GIB = 0.5;

type ComposeService = {
  image?: string;
  build?: { context?: string; dockerfile?: string; args?: string[] | Record<string, string> };
  entrypoint?: string[] | string;
  command?: string[] | string;
  environment?: Record<string, string | number | boolean | null>;
  user?: string | undefined;
  userns_mode?: string | undefined;
  mem_limit?: string;
  memswap_limit?: string;
  tmpfs?: string[];
  volumes?: (string | { source?: string; target?: string })[];
};

const list = (value: string[] | string | undefined) => (Array.isArray(value) ? value : value ? [value] : []);
const imageName = (service: string, tag: string) => `localhost/slk-podman-${service}:${tag}`;

/** Translate the rendered Compose builder into a standalone hardened Podman run that writes to `volume`. */
export function frontendBuildArguments(builder: ComposeService, volume: string): string[] {
  if (!builder.image || !builder.user || !builder.userns_mode)
    throw new Error("Incomplete frontend builder definition");
  const volumes = (builder.volumes ?? []).map((mount) => {
    if (typeof mount !== "string") throw new Error("Unexpected frontend builder mount");
    const [name, ...rest] = mount.split(":");
    if (name !== "frontend-output" || rest[0] !== "/release") throw new Error("Unexpected frontend builder mount");
    return [volume, ...rest].join(":");
  });
  if (volumes.length !== 1) throw new Error("The frontend builder must write exactly one output volume");
  return [
    "--remote=false",
    "run",
    "--rm",
    "--pull=never",
    "--user",
    builder.user,
    "--userns",
    builder.userns_mode,
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges",
    ...(builder.mem_limit ? ["--memory", builder.mem_limit] : []),
    ...(builder.memswap_limit ? ["--memory-swap", builder.memswap_limit] : []),
    ...(builder.tmpfs ?? []).flatMap((mount) => ["--tmpfs", mount]),
    ...Object.entries(builder.environment ?? {}).flatMap(([key, value]) => ["--env", `${key}=${value ?? ""}`]),
    ...volumes.flatMap((mount) => ["--volume", mount]),
    "--entrypoint",
    JSON.stringify(list(builder.entrypoint)),
    builder.image,
    ...list(builder.command),
  ];
}

/** Keep an operator's paired limits intact, including a swap-only ceiling below 6 GiB. */
export function localBuildEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const local = { ...env };
  // On swapless workstations the 3 GiB Node heap plus native bundler memory can exhaust 4 GiB.
  if (!local.SLK_FRONTEND_BUILD_MEMORY_LIMIT && !local.SLK_FRONTEND_BUILD_SWAP_LIMIT)
    local.SLK_FRONTEND_BUILD_MEMORY_LIMIT = "6G";
  return local;
}

/** Build the staging application images and frontend output from `worktree` without private configuration. */
export async function buildPrebuiltRelease(worktree: string, revision: string, volume: string, command = run) {
  if (!revisionPattern.test(revision)) throw new Error("A full origin/staging revision is required");
  const tag = `prebuilt-${revision}`;
  const environment: NodeJS.ProcessEnv = {
    ...localBuildEnvironment(process.env),
    SLK_PODMAN_TAG: tag,
    SLK_RELEASE_REVISION: revision,
    // Compose needs a value to render; the standalone runs below set their own confinement.
    SLK_PODMAN_SECCOMP: "/nonexistent/rendering-only",
  };
  const execute: UpdateCommand = (program, args, options: RunOptions = {}) =>
    command(program, args, { cwd: worktree, env: environment, ...options });
  await prepareReleaseRuntimes(worktree, execute, [
    "slk-runtime-env:local",
    "slk-podman-directus-runtime:local",
    "slk-podman-frontend-runtime:local",
  ]);
  const rendered = yaml.parse(
    await execute(
      "podman-compose",
      [
        "-p",
        "slk-prebuild",
        "-f",
        "podman-compose.yaml",
        "-f",
        "podman-compose.prod.yaml",
        "--profile",
        "build",
        "config",
      ],
      { capture: true },
    ),
  ) as { services: Record<string, ComposeService> };
  for (const service of prebuiltServices) {
    const definition = rendered.services[service];
    const build = definition?.build;
    if (!definition || definition.image !== imageName(service, tag) || !build?.context || !build.dockerfile)
      throw new Error(`Unexpected ${service} build definition`);
    const context = resolve(worktree, build.context);
    if (relative(resolve(worktree), context).startsWith("..")) throw new Error("Build context escapes the worktree");
    const args = Array.isArray(build.args)
      ? build.args
      : Object.entries(build.args ?? {}).map(([key, value]) => `${key}=${value}`);
    console.log(`Building ${definition.image}.`);
    await execute("podman", [
      "--remote=false",
      "build",
      "--pull=never",
      ...args.flatMap((value) => ["--build-arg", value]),
      "-t",
      definition.image,
      "-f",
      resolve(context, build.dockerfile),
      context,
    ]);
    const label = await execute(
      "podman",
      [
        "--remote=false",
        "image",
        "inspect",
        definition.image,
        "--format",
        '{{index .Config.Labels "org.opencontainers.image.revision"}}',
      ],
      { capture: true },
    );
    if (label.trim() !== revision) throw new Error("Built image does not identify origin/staging");
  }
  await execute("podman", ["--remote=false", "volume", "rm", "--force", volume], { quiet: true });
  await execute("podman", ["--remote=false", "volume", "create", volume], { quiet: true });
  const builder = rendered.services["frontend-build"];
  if (!builder) throw new Error("Missing frontend builder definition");
  console.log("Building the frontend output.");
  await execute("podman", frontendBuildArguments(builder, volume));
  const frontend = rendered.services.frontend!;
  await execute("podman", [
    "--remote=false",
    "run",
    "--rm",
    "--pull=never",
    "--network",
    "none",
    "--user",
    frontend.user ?? "1000:1000",
    "--userns",
    frontend.userns_mode ?? "keep-id:uid=1000,gid=1000",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges",
    "--read-only",
    "--volume",
    `${volume}:/frontend/.output:ro,U`,
    "--entrypoint",
    "node",
    imageName("frontend", tag),
    "scripts/productionOutput.mts",
    "verify",
  ]);
}

/**
 * Run an export command with its stdout on a real pipe. Podman reopens `/dev/stdout` by path for exports, which
 * fails with ENXIO on the socket Node gives child processes; pipefail keeps the exporter's exit status.
 */
export function pipedProducer(program: string, args: string[]): [string, string[]] {
  return ["bash", ["-c", 'set -o pipefail; "$@" | cat', "slk-export", program, ...args]];
}

/** Stream a local Podman export, gzip-compressed, into a staging import over SSH. */
export async function streamToStaging(
  producer: [string, string[]],
  host: string,
  remote: RemoteOptions,
  action: PrebuiltImport,
  revision: string,
) {
  const source = spawn(producer[0], producer[1], { stdio: ["ignore", "pipe", "inherit"] });
  const ssh = spawn("ssh", sshArguments(host, stagingCommand(action, remote, revision), true), {
    stdio: ["pipe", "inherit", "inherit"],
  });
  const exits = Promise.all([once(source, "close"), once(ssh, "close")]);
  let streamed: unknown;
  try {
    await pipeline(source.stdout, createGzip({ level: 1 }), ssh.stdin);
  } catch (error) {
    streamed = error;
    source.kill();
  }
  const [[sourceStatus], [sshStatus]] = (await exits) as [[number | null], [number | null]];
  if (sshStatus === 255) throw unreachable(host);
  if (sourceStatus !== 0 || sshStatus !== 0 || streamed)
    throw new Error(`Prebuilt ${action.slice(7)} transfer failed (local ${sourceStatus}, remote ${sshStatus}).`);
}

/**
 * Check out the build source with ordinary file modes. The CLI runs with umask 077, which would make every checked-out
 * file 0600; image COPY steps keep those modes, so the containers' unprivileged users could not read them. The
 * private temporary parent directory keeps the worktree inaccessible to other local users.
 */
export async function checkoutBuildSource(repository: string, worktree: string, revision: string) {
  const previous = process.umask(0o022);
  try {
    await run("git", ["worktree", "add", "--detach", worktree, revision], { cwd: repository, capture: true });
    await run("git", ["submodule", "update", "--init", "--recursive"], { cwd: worktree });
  } finally {
    process.umask(previous);
  }
}

/** Workstation entry point for `slk deploy staging --local-build`. */
export async function deployPrebuiltStaging(remote: RemoteOptions = {}) {
  const host = checkRemoteOptions({ ...remote, host: remote.host ?? DEFAULT_STAGING_ALIAS });
  const git = (args: string[]) => run("git", args, { cwd: root, capture: true });
  const revision = await fetchReleaseRevision(root, "staging");
  const tag = `prebuilt-${revision}`;
  const volume = `slk-prebuild_frontend-output_${revision.slice(0, 12)}`;
  const base = mkdtempSync(join(tmpdir(), "slk-prebuild-"));
  const worktree = join(base, "source");
  console.log(`Building staging release ${revision.slice(0, 12)} from origin/staging in a clean worktree.`);
  try {
    await checkoutBuildSource(root, worktree, revision);
    await buildPrebuiltRelease(worktree, revision, volume);
    console.log(`Transferring images to ${host}.`);
    await streamToStaging(
      pipedProducer("podman", [
        "--remote=false",
        "save",
        "-m",
        ...prebuiltServices.map((service) => imageName(service, tag)),
      ]),
      host,
      remote,
      "import-images",
      revision,
    );
    console.log(`Transferring the frontend output to ${host}.`);
    await streamToStaging(
      pipedProducer("podman", ["--remote=false", "volume", "export", volume]),
      host,
      remote,
      "import-output",
      revision,
    );
  } finally {
    await git(["worktree", "remove", "--force", worktree]).catch(() => "");
    rmSync(base, { recursive: true, force: true });
    for (const service of prebuiltServices) {
      const name = imageName(service, tag);
      // Name the tag explicitly; a bare `untag IMAGE` removes every tag of the image.
      await run("podman", ["--remote=false", "image", "untag", name, name], { quiet: true }).catch(() => "");
    }
    await run("podman", ["--remote=false", "volume", "rm", "--force", volume], { quiet: true }).catch(() => "");
  }
  console.log(`Starting the staging update for ${revision.slice(0, 12)}.`);
  await runStagingUpdate(remote, revision);
}

function storeAvailableBytes() {
  const [program, args] = confinedPodman(["info", "--format", "{{.Store.GraphRoot}}"]);
  const result = spawnSync(program, args, { encoding: "utf8" });
  const store = result.stdout?.trim() ?? "";
  if (result.status !== 0 || !store.startsWith("/")) throw new Error("Cannot identify the Podman image store");
  const stats = statfsSync(store);
  return stats.bavail * stats.bsize;
}

function hostPodman(args: string[], stdin: "ignore" | "inherit" = "ignore") {
  const [program, argv] = confinedPodman(args);
  const result = spawnSync(program, argv, { encoding: "utf8", stdio: [stdin, "pipe", "inherit"] });
  if (result.status !== 0) throw new Error(`Prebuilt import failed during ${args.slice(0, 2).join(" ")}`);
  return result.stdout.trim();
}

/** Staging-host side of a transfer; runs as deploy while holding the project's update lock. */
export function importPrebuilt(kind: PrebuiltImport, config: string, revision: string) {
  const environment = hostEnvironment(config, false);
  if (environment.SLK_DEPLOYMENT_TARGET !== "staging") throw new Error("Prebuilt imports are limited to staging");
  const project = environment.SLK_PODMAN_PROJECT ?? "";
  if (!/^[a-z0-9][a-z0-9_-]+$/.test(project)) throw new Error("An explicit deployment project is required");
  if (kind === "import-images") {
    const active = environment.SLK_PODMAN_TAG ?? "";
    // Drop images of abandoned attempts first; the active release stays protected.
    const retention = spawnSync(
      process.execPath,
      [
        join(root, "bin/cli/image-retention.ts"),
        "--project",
        project,
        "--apply",
        "--locked",
        "--volumes",
        "--active",
        active,
      ],
      { stdio: ["ignore", "ignore", "inherit"] },
    );
    if (retention.status !== 0) throw new Error("Image retention failed before the prebuilt import");
    assertReleaseDisk(storeAvailableBytes(), PREBUILT_IMAGE_IMPORT_DISK_GIB);
    hostPodman(["load"], "inherit");
    for (const service of prebuiltServices) {
      const label = hostPodman([
        "image",
        "inspect",
        imageName(service, `prebuilt-${revision}`),
        "--format",
        '{{index .Config.Labels "org.opencontainers.image.revision"}}',
      ]);
      if (label !== revision) throw new Error("Transferred images do not identify the requested revision");
    }
    console.log(`Imported prebuilt images for ${revision.slice(0, 12)}.`);
    return;
  }
  assertReleaseDisk(storeAvailableBytes(), PREBUILT_OUTPUT_IMPORT_DISK_GIB);
  const volume = prebuiltOutputVolume(project, revision);
  hostPodman(["volume", "rm", "--force", volume]);
  hostPodman(["volume", "create", volume]);
  hostPodman(["volume", "import", volume, "-"], "inherit");
  console.log(`Imported prebuilt frontend output for ${revision.slice(0, 12)}.`);
}

/** Run an import under the same non-blocking update lock as the release updater. */
export function lockedPrebuiltImport(kind: PrebuiltImport, config: string, revision: string) {
  if (process.platform !== "linux" || !process.getuid?.())
    throw new Error("Run prebuilt imports as the rootless deployment user on Linux");
  if (!revisionPattern.test(revision)) throw new Error("A full 40-character revision is required");
  const project = hostEnvironment(config, false).SLK_PODMAN_PROJECT ?? "";
  if (!/^[a-z0-9][a-z0-9_-]+$/.test(project)) throw new Error("An explicit deployment project is required");
  const runtime = process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid()}`;
  const directory = join(runtime, "slk-podman");
  if (!existsSync(directory)) mkdirSync(directory, { recursive: true, mode: 0o700 });
  const result = spawnSync(
    "flock",
    [
      "--nonblock",
      "--conflict-exit-code",
      "75",
      join(directory, `${project}.update.lock`),
      process.execPath,
      fileURLToPath(import.meta.url),
      "--locked",
      kind,
      config,
      revision,
    ],
    { stdio: "inherit", env: { ...process.env, XDG_RUNTIME_DIR: runtime } },
  );
  if (result.status === 75) throw new Error("A staging update is running; retry the transfer afterwards");
  if (result.status !== 0) throw new Error("Prebuilt import failed");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [mode, kind, config, revision] = process.argv.slice(2);
    if (
      mode !== "--locked" ||
      (kind !== "import-images" && kind !== "import-output") ||
      !config ||
      !revision ||
      !revisionPattern.test(revision) ||
      process.argv.length !== 6
    )
      throw new Error("Use slk prebuilt import-images|import-output <config> <revision> --env production");
    importPrebuilt(kind, config, revision);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Prebuilt import failed");
    process.exitCode = 1;
  }
}
