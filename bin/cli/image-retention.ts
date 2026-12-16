/** Standalone host maintenance: never stop containers or prune volumes. */
import { existsSync, readdirSync, readFileSync, lstatSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { join } from "node:path";

type Image = { Id: string; Names?: string[] | null; RepoTags?: string[] | null; Created: number; Containers?: number };
const releaseTag =
  /^localhost\/slk-podman-(?:frontend|directus|maintenance):(release-[a-f0-9]{8,40}|prebuilt-[a-f0-9]{40})$/;
export const retainedTag = /^(?:release-[a-f0-9]{8,40}|prebuilt-[a-f0-9]{40})$/;

export function imageRetentionPlan(rows: Image[], releases: string[]) {
  if (!releases.length || releases.some((tag) => !retainedTag.test(tag)))
    throw new Error("Successful release records required before image cleanup");
  const unique = new Map<string, Image & { Names: string[] }>();
  for (const image of rows) {
    if (!/^[a-f0-9]{64}$/.test(image.Id) || !Number.isFinite(image.Created)) throw new Error("Invalid image metadata");
    const previous = unique.get(image.Id);
    unique.set(image.Id, {
      ...image,
      Containers: Math.max(previous?.Containers ?? 0, image.Containers ?? 0),
      Names: [...new Set([...(previous?.Names ?? []), ...(image.Names ?? image.RepoTags ?? [])])],
    });
  }
  const preserve = [...unique.values()].filter(
    (image) =>
      image.Containers ||
      image.Names.some((name) => {
        const revision = releaseTag.exec(name)?.[1];
        // All non-release tags, including recovery, runtime bases and data services,
        // remain protected. Container references independently protect active tags.
        return !revision || releases.includes(revision);
      }),
  );
  return { releases, preserve, imageCount: unique.size };
}

/** Local rootless Podman, entering the deployment AppArmor profile unless a confined caller already runs inside it. */
export function confinedPodman(args: string[]): [string, string[]] {
  const confine =
    existsSync("/etc/apparmor.d/slk-rootless") &&
    !readFileSync("/proc/self/attr/current", "utf8").includes("slk-rootless");
  return confine
    ? ["aa-exec", ["-p", "slk-rootless", "--", "podman", "--remote=false", ...args]]
    : ["podman", ["--remote=false", ...args]];
}

function podman(args: string[], capture = true) {
  const [program, argv] = confinedPodman(args);
  const result = spawnSync(program, argv, {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
  });
  if (result.status !== 0) throw new Error(`Image maintenance failed during ${args[0]}`);
  return result.stdout ?? "";
}

export type RetentionOptions = {
  /** The active release from the private host configuration; protected even without an activation record. */
  active?: string | undefined;
  /** Further explicit tags to protect, such as a prebuilt release that is about to be staged. */
  keep?: string[] | undefined;
  /** Also remove staged frontend output volumes of unprotected release attempts for this project. */
  volumesFor?: string | undefined;
};

export function retainImages(apply = false, options: RetentionOptions = {}) {
  const state = join(homedir(), ".local/state/slk-releases");
  const activated = (existsSync(state) ? readdirSync(state, { withFileTypes: true }) : [])
    .filter(
      (entry) =>
        entry.isDirectory() &&
        /^release-[a-f0-9]{8,40}$/.test(entry.name) &&
        existsSync(join(state, entry.name, "activate.ok")),
    )
    .map((entry) => ({ tag: entry.name, stat: lstatSync(join(state, entry.name, "activate.ok")) }))
    .filter(({ stat }) => stat.isFile() && !stat.isSymbolicLink())
    .sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs)
    .slice(0, 2)
    .map(({ tag }) => tag);
  const releases = [...new Set([...activated, ...(options.active ? [options.active] : []), ...(options.keep ?? [])])];
  const plan = imageRetentionPlan(JSON.parse(podman(["images", "--all", "--format", "json"])) as Image[], releases);
  console.log(
    JSON.stringify({
      releases: plan.releases,
      imagesBefore: plan.imageCount,
      protectedImages: plan.preserve.map((i) => i.Id),
      applied: apply,
    }),
  );
  if (!apply) return;
  const pins: string[] = [];
  try {
    for (const image of plan.preserve) {
      if (image.Containers) continue;
      const name = `slk-retention-${process.pid}-${image.Id.slice(0, 12)}`;
      podman([
        "create",
        "--pull",
        "never",
        "--name",
        name,
        "--network",
        "none",
        "--image-volume",
        "ignore",
        "--read-only",
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges",
        "--entrypoint",
        "/bin/true",
        image.Id,
      ]);
      pins.push(name);
    }
    podman(["image", "prune", "--all", "--force"], false);
  } finally {
    const failed: string[] = [];
    for (const name of pins) {
      try {
        podman(["rm", name]);
      } catch {
        failed.push(name);
      }
    }
    if (failed.length) throw new Error("Image retention pins need operator cleanup");
  }
  if (options.volumesFor) {
    const volumes = podman(["volume", "ls", "--format", "{{.Name}}"]).split("\n").filter(Boolean);
    for (const name of stagedVolumesToRemove(volumes, options.volumesFor, releases)) {
      try {
        podman(["volume", "rm", name]);
      } catch {
        // A volume still mounted by a container is not an abandoned release attempt.
        console.error(`Kept staged output volume ${name}; it is still in use.`);
      }
    }
  }
  podman(["system", "df"], false);
}

/** Staged output volumes of release attempts that are neither active, activated nor explicitly kept. */
export function stagedVolumesToRemove(volumes: string[], project: string, releases: string[]) {
  if (!/^[a-z0-9][a-z0-9_-]+$/.test(project)) throw new Error("Explicit project required");
  const kept = new Set(
    releases.map((tag) => (tag.startsWith("release-") ? tag.slice(8) : `prebuilt-${tag.slice(9, 21)}`)),
  );
  const prefix = `${project}_frontend-output_`;
  return volumes.filter((name) => {
    if (!name.startsWith(prefix)) return false;
    const suffix = name.slice(prefix.length);
    // The active output and rollback copies (`before_*`) never match these patterns.
    return /^(?:[a-f0-9]{8,40}|prebuilt-[a-f0-9]{12})$/.test(suffix) && !kept.has(suffix);
  });
}

export function imageRetentionLocks(runtime: string, project: string, command: string, args: string[]): string[] {
  return [
    "--nonblock",
    "--conflict-exit-code",
    "75",
    `${runtime}/${project}.update.lock`,
    "flock",
    "--nonblock",
    "--conflict-exit-code",
    "75",
    `${runtime}/${project}.release.lock`,
    "flock",
    "--nonblock",
    "--conflict-exit-code",
    "75",
    `${runtime}/${project}.lock`,
    command,
    ...args,
  ];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.platform !== "linux" || process.getuid?.() === 0)
      throw new Error("Run as the rootless deployment user on Linux");
    const { values } = parseArgs({
      options: {
        project: { type: "string" },
        apply: { type: "boolean", default: false },
        locked: { type: "boolean", default: false },
        active: { type: "string" },
        keep: { type: "string", multiple: true },
        volumes: { type: "boolean", default: false },
      },
    });
    if (!values.project || !/^[a-z0-9][a-z0-9_-]+$/.test(values.project)) throw new Error("Explicit project required");
    for (const tag of [...(values.active ? [values.active] : []), ...(values.keep ?? [])])
      if (!retainedTag.test(tag)) throw new Error("Invalid protected release tag");
    const options: RetentionOptions = {
      active: values.active,
      keep: values.keep,
      volumesFor: values.volumes ? values.project : undefined,
    };
    if (!podman(["ps", "-aq", "--filter", `label=io.podman.compose.project=${values.project}`]).trim())
      throw new Error("Unknown Compose project; image maintenance refused");
    if (!values.apply || values.locked) retainImages(values.apply, options);
    else {
      const runtime = `/run/user/${process.getuid!()}/slk-podman`;
      if (!existsSync(runtime)) throw new Error("Prepare the project's runtime before maintenance");
      const result = spawnSync(
        "flock",
        imageRetentionLocks(runtime, values.project, process.execPath, [
          fileURLToPath(import.meta.url),
          "--project",
          values.project,
          "--apply",
          "--locked",
          ...(values.active ? ["--active", values.active] : []),
          ...(values.keep ?? []).flatMap((tag) => ["--keep", tag]),
          ...(values.volumes ? ["--volumes"] : []),
        ]),
        { stdio: "inherit" },
      );
      if (result.status === 75) console.log("Image retention skipped: release or stack operation is active.");
      else if (result.status !== 0) throw new Error("Image retention failed");
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Image retention failed");
    process.exitCode = 1;
  }
}
