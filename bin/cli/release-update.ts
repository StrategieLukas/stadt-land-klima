/** Unattended application releases. Git/backup/build failures leave the live applications alone. */
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  openSync,
  closeSync,
  writeFileSync,
  renameSync,
  statfsSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkRollbackCompatibility, gatewayStatus } from "./release-compatibility.ts";
import { verifyPublicReads } from "./release-reads.ts";
export { checkReleaseRead } from "./release-reads.ts";
import dotenv from "dotenv";
import { hostEnvironment } from "./host-environment.ts";
import { run, root, CommandError, type RunOptions } from "./process.ts";
import { runtime } from "./stack.ts";
import { releaseBackupUnit } from "./release-cloud.ts";
import {
  checkedDataCounts,
  fileDigest,
  privateReleasePath,
  releaseTagPattern,
  verifyCheckpoint,
} from "./release-checkpoint.ts";
import { applicationCountsSql, releaseSqlCommand } from "./release-backup.ts";
import { databaseShell } from "./database-shell.ts";

export type UpdateCommand = (program: string, args: string[], options?: RunOptions) => Promise<string>;
const releaseBranches = { production: "main", staging: "staging" } as const;
export type ReleaseTarget = keyof typeof releaseBranches;
const revisionPattern = /^[a-f0-9]{40}$/;

function assertReleaseTarget(environment: NodeJS.ProcessEnv, target: ReleaseTarget) {
  if (environment.SLK_DEPLOYMENT_TARGET !== target)
    throw new Error(`The private host configuration must set SLK_DEPLOYMENT_TARGET=${target}`);
}

export function assertReleaseResources(meminfo: string, diskBytes: number) {
  const kib = (key: string) => Number(new RegExp(`^${key}:\\s+(\\d+) kB$`, "m").exec(meminfo)?.[1] ?? 0);
  if (kib("MemAvailable") < 512 * 1024 || kib("MemAvailable") + kib("SwapFree") < 4.5 * 1024 * 1024)
    throw new Error("Release builds need at least 512 MiB available RAM and 4.5 GiB available RAM plus swap");
  assertReleaseDisk(diskBytes, 8);
}

/** Staging builds on the host need less headroom than production; prebuilt releases only stage and activate. */
export const STAGING_BUILD_DISK_GIB = 6;
export const STAGING_PREBUILT_DISK_GIB = 1;

export function assertReleaseDisk(diskBytes: number, minimumGiB: number, alternative?: string) {
  if (!Number.isFinite(diskBytes) || diskBytes < minimumGiB * 1024 ** 3)
    throw new Error(
      `Free at least ${minimumGiB} GiB in the Podman image store before updating${alternative ? `, ${alternative}` : ""}`,
    );
}

export const STAGING_LOCAL_BUILD_HINT = "or build on a workstation with ./bin/slk deploy staging --local-build";

/** Available bytes in the rootless Podman image store, measured with the deployment's own command runner. */
export async function podmanStoreAvailableBytes(execute: UpdateCommand) {
  const store = (
    await execute("podman", ["--remote=false", "info", "--format", "{{.Store.GraphRoot}}"], { capture: true })
  ).trim();
  if (!store.startsWith("/")) throw new Error("Cannot identify the Podman image store");
  const output = await execute("df", ["--output=avail", "-B1", "--", store], { capture: true });
  return Number(output.trim().split("\n").at(-1));
}

export const prebuiltTagPattern = /^prebuilt-[a-f0-9]{40}$/;
export const prebuiltServices = ["directus", "frontend"] as const;
export const prebuiltOutputVolume = (project: string, revision: string) =>
  `${project}_frontend-output_prebuilt-${revision.slice(0, 12)}`;

export function releaseUpdateConfig(home: string, explicit?: string): string {
  if (explicit) return resolve(explicit);
  const choices = ["production.env", "future.env"].map((name) => join(home, ".config/slk", name)).filter(existsSync);
  if (choices.length !== 1)
    throw new Error("Select one private host config: slk release update /absolute/host.env --env production");
  return choices[0]!;
}

export function releasePublicOrigin(repository: string, environment: NodeJS.ProcessEnv): string {
  const fields = dotenv.parse(
    readFileSync(environment.SLK_PODMAN_FRONTEND_ENV_FILE || join(repository, "src/frontend/.env")),
  );
  try {
    const url = new URL(fields.NUXT_PUBLIC_SITE_URL || fields.PUBLIC_URL || "");
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/")
      throw new Error();
    return url.origin;
  } catch {
    throw new Error("Configure a credential-free HTTPS PUBLIC_URL in the private frontend environment");
  }
}

/** The workstation and the release host must resolve the same fixed branch for each environment. */
export async function fetchReleaseRevision(
  repository: string,
  deployment: ReleaseTarget,
  execute: UpdateCommand = run,
) {
  const branch = releaseBranches[deployment];
  const ref = `refs/remotes/origin/${branch}`;
  await execute("git", ["fetch", "--no-tags", "origin", `+refs/heads/${branch}:${ref}`], { cwd: repository });
  const target = (
    await execute("git", ["rev-parse", "--verify", `${ref}^{commit}`], { cwd: repository, capture: true })
  ).trim();
  if (!revisionPattern.test(target)) throw new Error(`origin/${branch} did not identify a commit`);
  return target;
}

export async function resolveReleaseRevision(
  repository: string,
  deployment: ReleaseTarget,
  active: string,
  execute: UpdateCommand,
) {
  const git = (args: string[], capture = true) => execute("git", args, { cwd: repository, capture });
  if (!revisionPattern.test(active)) throw new Error("Cannot identify the active application revision");
  if (await git(["status", "--porcelain", "--untracked-files=normal"]))
    throw new Error("Commit or preserve working-tree changes before updating");
  const target = await fetchReleaseRevision(repository, deployment, execute);
  // Accept squash/rebase histories, but never silently downgrade to an older ancestor.
  let older = false;
  try {
    await git(["cat-file", "-e", `${active}^{commit}`]);
  } catch {
    await git(["fetch", "--no-tags", "origin", active], false);
  }
  if (target !== active) {
    try {
      await git(["merge-base", "--is-ancestor", target, active]);
      older = true;
    } catch (error) {
      if (!(error instanceof CommandError) || error.code !== 1) throw error;
    }
  }
  if (older) throw new Error(`origin/${releaseBranches[deployment]} is behind the deployed revision`);
  return target;
}

export async function restoreReleaseDatabase(directory: string, container: string, execute: UpdateCommand) {
  if (!/^[a-f0-9]{12,64}$/.test(container)) throw new Error("Invalid database container identity");
  const expected = checkedDataCounts(JSON.parse(readFileSync(join(directory, "database.before.json"), "utf8")));
  const temporary = `slk_release_verify_${randomUUID().replaceAll("-", "")}`;
  const command = (script: string, args: string[], options: RunOptions = {}) =>
    execute(
      "podman",
      [
        "--remote=false",
        "exec",
        ...(options.input === undefined ? [] : ["-i"]),
        container,
        ...databaseShell(script, "slk-verify", ...args),
      ],
      options,
    );
  await command('exec createdb -U "${POSTGRES_USER:?}" --template template0 "$1"', [temporary]);
  try {
    const fd = openSync(join(directory, "database.before.dump"), "r");
    try {
      await command(
        'exec pg_restore -U "${POSTGRES_USER:?}" --no-owner --no-privileges --exit-on-error -d "$1"',
        [temporary],
        { input: fd },
      );
    } finally {
      closeSync(fd);
    }
    const actual = checkedDataCounts(
      JSON.parse(
        await execute(
          "podman",
          ["--remote=false", "exec", container, ...releaseSqlCommand(temporary, applicationCountsSql)],
          { capture: true },
        ),
      ),
    );
    if (Object.keys(expected).some((key) => expected[key] !== actual[key]))
      throw new Error("Restored application/translation-memory counts differ from the backup");
  } finally {
    await command('exec dropdb -U "${POSTGRES_USER:?}" --force "$1"', [temporary]);
  }
}

export const releaseRuntimeImages = [
  "slk-runtime-env:local",
  "slk-podman-directus-runtime:local",
  "slk-podman-frontend-runtime:local",
  "slk-caddy",
] as const;

export async function prepareReleaseRuntimes(
  repository: string,
  execute: UpdateCommand,
  only: readonly (typeof releaseRuntimeImages)[number][] = releaseRuntimeImages,
) {
  const caddy = /^FROM localhost\/slk-caddy:([\d.]+)$/m.exec(
    readFileSync(join(repository, "podman/maintenance/Containerfile"), "utf8"),
  )?.[1];
  if (!caddy) throw new Error("Cannot identify the pinned Caddy runtime");
  for (const [image, file, context] of [
    ["slk-runtime-env:local", "podman/environment/Containerfile", "podman/environment"],
    ["slk-podman-directus-runtime:local", "podman/directus/RuntimeContainerfile", "podman/directus"],
    ["slk-podman-frontend-runtime:local", "podman/frontend/RuntimeContainerfile", "podman/frontend"],
    [`slk-caddy:${caddy}`, "caddy/Containerfile", "caddy"],
  ]) {
    if (!only.some((name) => image === name || image!.startsWith(`${name}:`))) continue;
    const paths = (await execute("git", ["ls-files", "--", context!], { capture: true })).split("\n").filter(Boolean);
    const hash = createHash("sha256");
    // Include the shared runtime source in dependant runtime hashes too.
    const shared = (await execute("git", ["ls-files", "--", "podman/environment"], { capture: true }))
      .split("\n")
      .filter(Boolean);
    for (const path of [...new Set([...paths, ...shared])].sort())
      hash.update(path + "\0").update(readFileSync(join(repository, path)));
    const digest = hash.digest("hex");
    let previous = "";
    try {
      previous = await execute(
        "podman",
        [
          "--remote=false",
          "image",
          "inspect",
          `localhost/${image}`,
          "--format",
          '{{index .Config.Labels "io.slk.release.inputs"}}',
        ],
        { capture: true },
      );
    } catch {
      /* First build. */
    }
    if (previous.trim() === digest) continue;
    await execute("podman", [
      "--remote=false",
      "build",
      "--pull=missing",
      "--memory=3g",
      "--memory-swap=6g",
      "--label",
      `io.slk.release.inputs=${digest}`,
      "-t",
      `localhost/${image}`,
      "-f",
      file!,
      context!,
    ]);
  }
}

function assertRecoveryTarget(deployment: ReleaseTarget, prebuilt?: string, recoverFrom?: string) {
  if (
    recoverFrom !== undefined &&
    (deployment !== "staging" || !prebuilt || !revisionPattern.test(prebuilt) || !releaseTagPattern.test(recoverFrom))
  )
    throw new Error("Recovery requires a prebuilt staging revision and a failed release tag");
}

/** Only an interrupted staging activation with a missing frontend can reuse these snapshots. */
export async function stagingRecovery(
  home: string,
  project: string,
  previous: string,
  failed: string,
  execute: UpdateCommand,
) {
  if (!releaseTagPattern.test(failed) || failed === previous) throw new Error("Invalid failed release tag");
  const source = join(home, ".local/state/slk-releases", failed);
  const uid = process.getuid!();
  privateReleasePath(source, uid, true);
  for (const name of ["stage.ok", "revision", "homepage.before.json", "blocks.before.json"])
    privateReleasePath(join(source, name), uid);
  if (["activate.ok", "update.ok", "rollback.ok", "import.started"].some((name) => existsSync(join(source, name))))
    throw new Error("Recovery needs an incomplete staging activation without a pending homepage rollback");
  const revision = readFileSync(join(source, "revision"), "utf8").trim();
  if (!revisionPattern.test(revision) || !revision.startsWith(failed.slice(8)))
    throw new Error("Failed release checkpoint revision mismatch");
  const homepage = readFileSync(join(source, "homepage.before.json"), "utf8");
  const blocks = readFileSync(join(source, "blocks.before.json"), "utf8");
  if (!JSON.parse(homepage)?.id || !Array.isArray(JSON.parse(blocks)?.blocks))
    throw new Error("Invalid staging homepage checkpoint");
  const podman = (...args: string[]) => execute("podman", ["--remote=false", ...args], { capture: true });
  if (
    await podman(
      "ps",
      "-aq",
      "--filter",
      "label=io.podman.compose.project=" + project,
      "--filter",
      "label=io.podman.compose.service=frontend",
    )
  )
    throw new Error("Recovery refused while a frontend container exists");
  const maintenance = await podman(
    "inspect",
    project + "_maintenance_1",
    "--format",
    "{{.State.Running}} {{.ImageName}}",
  );
  if (maintenance !== "true localhost/slk-podman-maintenance:" + failed)
    throw new Error("Failed staging release is not serving maintenance");
  await podman("volume", "inspect", "--format", "{{.Name}}", project + "_frontend-output_before_" + failed.slice(8));
  const active = await podman(
    "image",
    "inspect",
    "localhost/slk-podman-frontend:" + previous,
    "--format",
    '{{index .Config.Labels "org.opencontainers.image.revision"}}',
  );
  return { active, homepage, blocks, revision };
}

export async function updateApplicationRelease(
  options: {
    repository: string;
    home: string;
    config: string;
    environment: NodeJS.ProcessEnv;
    deployment: ReleaseTarget;
    /** Staging only: the origin/staging revision whose images and frontend output were imported ahead of time. */
    prebuilt?: string | undefined;
    recoverFrom?: string | undefined;
  },
  command: UpdateCommand = run,
) {
  const { repository, home, config, deployment, prebuilt, recoverFrom } = options;
  assertRecoveryTarget(deployment, prebuilt, recoverFrom);
  const environment = { ...options.environment };
  assertReleaseTarget(environment, deployment);
  if (prebuilt !== undefined && (deployment !== "staging" || !revisionPattern.test(prebuilt)))
    throw new Error("Prebuilt releases are limited to staging and need a full origin/staging revision");
  const deploymentName = deployment === "staging" ? "Staging" : "Production";
  const project = environment.SLK_PODMAN_PROJECT ?? "";
  const previous = environment.SLK_PODMAN_TAG ?? "";
  if (!/^[a-z0-9][a-z0-9_-]+$/.test(project) || !releaseTagPattern.test(previous))
    throw new Error("An explicit existing deployment project and active release tag are required");
  const publicOrigin = releasePublicOrigin(repository, environment);
  const port = environment.SLK_PODMAN_WEB_PORT || "9000";
  if (!/^\d{4,5}$/.test(port) || Number(port) < 1024 || Number(port) > 65535)
    throw new Error("Invalid deployment web port");
  const execute: UpdateCommand = (program, args, settings = {}) =>
    command(program, args, { cwd: repository, env: environment, ...settings });
  const cli = (args: string[]) => execute(process.execPath, ["bin/slk", ...args]);
  const recovery = recoverFrom ? await stagingRecovery(home, project, previous, recoverFrom, execute) : undefined;
  const active =
    recovery?.active ??
    (await execute(
      "podman",
      [
        "--remote=false",
        "inspect",
        `${project}_frontend_1`,
        "--format",
        '{{index .Config.Labels "org.opencontainers.image.revision"}}',
      ],
      { capture: true },
    ));
  const cms = await execute(
    "podman",
    [
      "--remote=false",
      "inspect",
      `${project}_directus_1`,
      "--format",
      '{{index .Config.Labels "org.opencontainers.image.revision"}}',
    ],
    { capture: true },
  );
  if (active !== cms || !revisionPattern.test(active) || !active.startsWith(previous.slice(8)))
    throw new Error("Running application images do not match the active release configuration");
  const branch = releaseBranches[deployment];
  const target = await resolveReleaseRevision(repository, deployment, active, execute);
  if (prebuilt !== undefined && prebuilt !== target)
    throw new Error(
      "origin/staging changed after the prebuilt transfer. Build and transfer the latest staging revision again.",
    );
  if (recovery) {
    if (target === active || target === recovery.revision) throw new Error("Use a new staging revision for recovery");
    await execute("git", ["merge-base", "--is-ancestor", recovery.revision, target]);
  }
  const pinnedNode = (await execute("git", ["show", `${target}:.node-version`], { capture: true }))
    .replace(/^v/, "")
    .trim();
  if (pinnedNode !== process.versions.node) throw new Error(`Install/use Node ${pinnedNode} before updating`);
  // Refuse tracked secrets before Git can replace ignored private files.
  const tree = (await execute("git", ["ls-tree", "-r", "--name-only", target], { capture: true })).split("\n");
  const privatePaths = Object.entries(environment)
    .filter(([key]) => /^SLK_PODMAN_.*_ENV_FILE$/.test(key))
    .map(([, path]) => relative(repository, path || ""));
  if (tree.some((path) => /(?:^|\/)\.env(?:$|\.(?!example$))/.test(path) || privatePaths.includes(path)))
    throw new Error(`${branch} must not track private environment files`);
  let localTip = "";
  try {
    localTip = await execute("git", ["rev-parse", "--verify", `refs/heads/${branch}`], { capture: true });
  } catch {
    /* The first deployment may need to create the local branch. */
  }
  if (localTip) {
    try {
      await execute("git", ["merge-base", "--is-ancestor", localTip, target], { capture: true });
    } catch {
      throw new Error(`Local ${branch} has diverged. Preserve its commits before updating.`);
    }
  }
  if (target !== active) await checkRollbackCompatibility(execute, active, target);
  const selectBranch = async () => {
    await execute(
      "git",
      localTip
        ? ["switch", "--no-overwrite-ignore", branch]
        : ["switch", "--no-overwrite-ignore", "--create", branch, target],
    );
    await execute("git", ["merge", "--ff-only", target]);
    if ((await execute("git", ["rev-parse", "HEAD"], { capture: true })) !== target)
      throw new Error(`${branch} changed during the update. Retry with its reviewed revision.`);
    await execute("git", ["branch", `--set-upstream-to=origin/${branch}`, branch]);
    await execute("git", ["submodule", "sync", "--recursive"]);
    await execute("git", ["submodule", "update", "--init", "--recursive"]);
    const gateway = gatewayStatus(repository, environment.SLK_CADDY_INSTALLED_SHA256);
    if (gateway !== "current")
      console.warn(
        `Host Caddy application.caddy: ${gateway}. Verify the host config separately before accepting this release.`,
      );
  };
  if (target === active) {
    await selectBranch();
    await verifyPublicReads(publicOrigin, port, execute);
    console.log(`${deploymentName} already serves ${target}; checked out ${branch}.`);
    return;
  }
  let tag = "";
  const releases = join(home, ".local/state/slk-releases");
  mkdirSync(releases, { recursive: true, mode: 0o700 });
  for (let length = 12; length <= 40; length++) {
    const candidate = `release-${target.slice(0, length)}`;
    if (!existsSync(join(releases, candidate))) {
      tag = candidate;
      break;
    }
  }
  if (!tag) throw new Error("Existing release attempts must be reviewed before retrying");
  const state = join(releases, tag);
  environment.SLK_RELEASE_PREVIOUS_REVISION = active;
  const release = (action: string) => cli(["release", action, config, tag, previous, "--env", "production"]);
  if (deployment === "production") {
    const unit = releaseBackupUnit(tag);
    if (
      (await execute("systemctl", ["show", unit, "--property=LoadState", "--value"], { capture: true })).trim() !==
      "loaded"
    )
      throw new Error("Install the reviewed host maintenance configuration once to enable release backups");
    try {
      await execute("sudo", ["-n", "-l", "/usr/bin/systemctl", "start", unit], { capture: true });
    } catch {
      throw new Error("Install the reviewed release-backup sudo rule before updating; no application was changed");
    }
    console.log(`Backing up ${previous}; preparing ${tag} from origin/main.`);
    await release("backup");
    await verifyCheckpoint(state, process.getuid!());
    const request = join(releases, `backup.request.${randomUUID()}.tmp`);
    writeFileSync(request, JSON.stringify({ tag }) + "\n", { mode: 0o600, flag: "wx" });
    renameSync(request, join(releases, "backup.request.json"));
    await execute("sudo", ["-n", "/usr/bin/systemctl", "start", unit]);
    privateReleasePath(join(state, "backup.offhost.json"), process.getuid!());
    const proof = JSON.parse(readFileSync(join(state, "backup.offhost.json"), "utf8")) as Record<string, unknown>;
    if (
      proof.tag !== tag ||
      typeof proof.snapshot !== "string" ||
      !/^[a-f0-9]{8,64}$/.test(proof.snapshot) ||
      proof.manifest !== (await fileDigest(join(state, "backups.sha256")))
    )
      throw new Error("Off-host verification does not match this checkpoint");
    const database = await execute(
      "podman",
      [
        "--remote=false",
        "ps",
        "-q",
        "--filter",
        `label=io.podman.compose.project=${project}`,
        "--filter",
        "label=io.podman.compose.service=db",
      ],
      { capture: true },
    );
    await restoreReleaseDatabase(state, database, execute);
    writeFileSync(join(state, "backup.verified"), "Off-host checksums and isolated database restore verified.\n", {
      mode: 0o600,
      flag: "wx",
    });
  } else {
    console.log(`Preparing ${tag} from origin/staging.`);
  }
  await selectBranch();
  await execute("npm", ["ci", "--prefix", "bin", "--ignore-scripts", "--no-audit", "--no-fund"]);
  const prebuiltTag = prebuilt === undefined ? undefined : `prebuilt-${prebuilt}`;
  // The update lock is already held, so retention runs in its --locked mode.
  const retainStagingImages = (active: string, keep: string[]) =>
    execute(process.execPath, [
      "bin/cli/image-retention.ts",
      "--project",
      project,
      "--apply",
      "--locked",
      "--volumes",
      "--active",
      active,
      ...keep.flatMap((value) => ["--keep", value]),
    ]);
  if (deployment === "staging") {
    // Staging hosts are small: drop images and outputs of abandoned attempts before building.
    await retainStagingImages(previous, prebuiltTag ? [prebuiltTag] : []);
    assertReleaseDisk(
      await podmanStoreAvailableBytes(execute),
      prebuiltTag ? STAGING_PREBUILT_DISK_GIB : STAGING_BUILD_DISK_GIB,
      prebuiltTag ? undefined : STAGING_LOCAL_BUILD_HINT,
    );
  }
  const podman = (args: string[]) => execute("podman", ["--remote=false", ...args], { capture: true });
  try {
    if (prebuiltTag) {
      await prepareReleaseRuntimes(repository, execute, ["slk-runtime-env:local", "slk-caddy"]);
      for (const service of prebuiltServices) {
        const image = `localhost/slk-podman-${service}`;
        const revision = await podman([
          "image",
          "inspect",
          `${image}:${prebuiltTag}`,
          "--format",
          '{{index .Config.Labels "org.opencontainers.image.revision"}}',
        ]);
        if (revision.trim() !== target) throw new Error("Prebuilt images do not identify origin/staging");
        await podman(["tag", `${image}:${prebuiltTag}`, `${image}:${tag}`]);
      }
      const source = prebuiltOutputVolume(project, target);
      const staged = `${project}_frontend-output_${tag.slice(8)}`;
      await podman(["volume", "inspect", "--format", "{{.Name}}", source]);
      await podman(["volume", "create", staged]);
      await execute("bash", [
        "-c",
        'set -euo pipefail; podman --remote=false volume export "$1" | podman --remote=false volume import "$2" -',
        "slk-prebuilt-output",
        source,
        staged,
      ]);
      // run.sh refuses to fall back to an on-host frontend build when this is set.
      environment.SLK_RELEASE_PREBUILT_OUTPUT = "1";
      await release("stage-prebuilt");
    } else {
      await prepareReleaseRuntimes(repository, execute);
      await release("stage");
    }
  } finally {
    if (prebuiltTag) {
      // Name the tag twice: a bare `untag IMAGE` would also strip the release tag just applied.
      for (const service of prebuiltServices) {
        const name = `localhost/slk-podman-${service}:${prebuiltTag}`;
        await podman(["image", "untag", name, name]).catch(() => "");
      }
      await podman(["volume", "rm", prebuiltOutputVolume(project, target)]).catch(() => "");
    }
  }
  // stage completes while the old application continues serving requests.
  if (recovery && recoverFrom) {
    // Recheck the failed release under the update lock after the potentially long build.
    const checked = await stagingRecovery(home, project, previous, recoverFrom, execute);
    if (JSON.stringify(checked) !== JSON.stringify(recovery))
      throw new Error("Staging checkpoint changed during recovery");
    for (const [name, value] of [
      ["homepage.before.json", recovery.homepage],
      ["blocks.before.json", recovery.blocks],
      ["recovery.from", recoverFrom],
    ] as const)
      writeFileSync(join(state, name), value, { mode: 0o600, flag: "wx" });
  }
  await release("activate");
  try {
    await verifyPublicReads(publicOrigin, port, execute);
    for (const service of ["frontend", "directus"]) {
      const revision = await execute(
        "podman",
        [
          "--remote=false",
          "inspect",
          `${project}_${service}_1`,
          "--format",
          '{{index .Config.Labels "org.opencontainers.image.revision"}}',
        ],
        { capture: true },
      );
      if (revision !== target) throw new Error(`Application revision differs from origin/${branch}`);
    }
  } catch (error) {
    await release("rollback");
    throw error;
  }
  writeFileSync(join(state, "update.ok"), target + "\n", { mode: 0o600 });
  if (deployment === "staging") {
    try {
      await retainStagingImages(tag, [previous]);
    } catch {
      console.error("Post-update image retention failed; the updated release remains active.");
    }
  }
  console.log(
    `${deploymentName} updated to ${target}. YAML imported, application reads verified, datastores preserved.`,
  );
}

export function releaseUpdateServiceArguments(
  unit: string,
  project: string,
  lock: string,
  config: string,
  environment: NodeJS.ProcessEnv,
  apparmor: boolean,
  deployment: ReleaseTarget,
  prebuilt?: string,
  recoverFrom?: string,
): string[] {
  assertRecoveryTarget(deployment, prebuilt, recoverFrom);
  if (prebuilt !== undefined && (deployment !== "staging" || !revisionPattern.test(prebuilt)))
    throw new Error("Prebuilt releases are limited to staging and need a full origin/staging revision");
  return [
    "--user",
    "--wait",
    "--collect",
    "--unit",
    unit,
    "--property=KillMode=process",
    "--property=StandardOutput=journal",
    "--property=StandardError=journal",
    ...(/^[a-f0-9]{64}$/.test(environment.SLK_CADDY_INSTALLED_SHA256 ?? "")
      ? ["--setenv", `SLK_CADDY_INSTALLED_SHA256=${environment.SLK_CADDY_INSTALLED_SHA256}`]
      : []),
    "--setenv",
    `PATH=${environment.PATH}`,
    "--setenv",
    `XDG_RUNTIME_DIR=${environment.XDG_RUNTIME_DIR}`,
    "--setenv",
    `DBUS_SESSION_BUS_ADDRESS=${environment.DBUS_SESSION_BUS_ADDRESS}`,
    "--setenv",
    `SLK_RELEASE_UPDATE_LOCKED=${project}`,
    "--setenv",
    `CONTAINERS_CONF_OVERRIDE=${environment.CONTAINERS_CONF_OVERRIDE || ""}`,
    ...(apparmor ? ["aa-exec", "-p", "slk-rootless", "--"] : []),
    "flock",
    "--close",
    "--nonblock",
    lock,
    process.execPath,
    fileURLToPath(import.meta.url),
    "--locked",
    config,
    deployment,
    ...(prebuilt === undefined ? [] : [prebuilt]),
    ...(recoverFrom === undefined ? [] : [recoverFrom]),
  ];
}

const releaseUnitPattern = /^slk-release-update-[a-z0-9][a-z0-9_-]*-[a-f0-9]{8}$/;

/** Fixed journal query for the last lines of a finished transient update unit. */
export function releaseUnitJournalArguments(unit: string) {
  if (!releaseUnitPattern.test(unit)) throw new Error("Invalid release update unit");
  return ["--user", "--unit", unit, "--no-pager", "--output", "cat", "--lines", "20"];
}

export async function releaseUpdate(
  explicit: string | undefined,
  deployment: ReleaseTarget,
  prebuilt?: string,
  recoverFrom?: string,
) {
  assertRecoveryTarget(deployment, prebuilt, recoverFrom);
  if (prebuilt !== undefined && (deployment !== "staging" || !revisionPattern.test(prebuilt)))
    throw new Error("Prebuilt releases are limited to staging and need a full origin/staging revision");
  if (process.platform !== "linux" || !process.getuid?.())
    throw new Error("Run release update as the deployment user on Linux");
  const expected = readFileSync(join(root, ".node-version"), "utf8").trim().replace(/^v/, "");
  if (process.versions.node !== expected) {
    for (const binary of [
      "/usr/local/lib/slk/node",
      join(homedir(), `.local/lib/node-v${expected}-linux-x64/bin/node`),
      join(homedir(), `.local/opt/node-v${expected}-linux-x64/bin/node`),
    ]) {
      if (!existsSync(binary)) continue;
      if ((await run(binary, ["--version"], { capture: true })) !== `v${expected}`) continue;
      if (!process.execve) throw new Error("Native process replacement is required");
      process.execve(binary, [binary, ...process.argv.slice(1)], {
        ...process.env,
        PATH: `${dirname(binary)}:${process.env.PATH || ""}`,
      });
    }
    throw new Error(`Install the pinned Node ${expected} runtime before updating`);
  }
  process.env.PATH = `${dirname(process.execPath)}:${process.env.PATH || ""}`;
  const config = releaseUpdateConfig(homedir(), explicit);
  const environment = hostEnvironment(config, false);
  assertReleaseTarget(environment, deployment);
  Object.assign(process.env, environment);
  process.env.XDG_RUNTIME_DIR ||= `/run/user/${process.getuid()}`;
  process.env.DBUS_SESSION_BUS_ADDRESS ||= `unix:path=${process.env.XDG_RUNTIME_DIR}/bus`;
  const rt = await runtime("production", "doctor");
  if (deployment === "production") {
    const store = await run("podman", ["--remote=false", "info", "--format", "{{.Store.GraphRoot}}"], {
      capture: true,
    });
    const disk = statfsSync(store);
    assertReleaseResources(readFileSync("/proc/meminfo", "utf8"), disk.bavail * disk.bsize);
  }
  const lock = join(process.env.XDG_RUNTIME_DIR, "slk-podman", `${rt.project}.update.lock`);
  const unit = `slk-release-update-${rt.project}-${randomUUID().slice(0, 8)}`;
  console.log(
    `Updating ${deployment} from origin/${releaseBranches[deployment]}. Follow progress: journalctl --user -u ${unit} -f`,
  );
  try {
    await run(
      "systemd-run",
      releaseUpdateServiceArguments(
        unit,
        rt.project,
        lock,
        config,
        process.env,
        existsSync("/etc/apparmor.d/slk-rootless"),
        deployment,
        prebuilt,
        recoverFrom,
      ),
    );
  } catch (error) {
    if (!(error instanceof CommandError)) throw error;
    // The unit logs only to the journal; show its final lines so remote callers see the cause.
    const log = await run("journalctl", releaseUnitJournalArguments(unit), { capture: true }).catch(() => "");
    if (log.trim()) console.error(log.trimEnd());
    throw new Error(`Release update unit ${unit} failed; see journalctl --user -u ${unit}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [mode, config, deployment, prebuilt, recoverFrom] = process.argv.slice(2);
    if (
      mode !== "--locked" ||
      !config ||
      (deployment !== "production" && deployment !== "staging") ||
      process.argv.length !== (prebuilt === undefined ? 5 : recoverFrom === undefined ? 6 : 7) ||
      !process.getuid?.()
    )
      throw new Error("Use slk release update --env production");
    await updateApplicationRelease({
      repository: root,
      home: homedir(),
      config,
      environment: hostEnvironment(config, false),
      deployment,
      prebuilt,
      recoverFrom,
    });
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Application update failed");
    process.exitCode = 1;
  }
}
