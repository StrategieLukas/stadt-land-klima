import assert from "node:assert/strict";
import {
  symlinkSync,
  chmodSync,
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { test } from "node:test";
import {
  assertPodmanContainer,
  assertPodmanHost,
  assertSeccompProfile,
  assertPrivatePodmanFile,
  hardenedPodmanSeccomp,
  blockedPodmanSyscalls,
  podmanServices,
  assertAppArmorLabel,
  assertInheritedAppArmor,
} from "../../lib/podman-security.js";
import {
  podmanEnvironmentPlan,
  managedPodmanEnvironment,
  managedPodmanProductionEnvironment,
  managedPodmanDevelopmentEnvironment,
} from "../../lib/podman-environment.js";
import { assertReleasePolicy } from "./lib/releasePolicy.js";

const require = createRequire(new URL("../../../src/frontend/package.json", import.meta.url));
const yaml = require("yaml") as { parse: (value: string, options: { merge: true }) => Record<string, any> };
const parse = (value: string) => yaml.parse(value, { merge: true });
const read = (file: string) => readFileSync(new URL("../../../" + file, import.meta.url), "utf8");
const base = parse(read("podman-compose.yaml"));
const production = parse(read("podman-compose.prod.yaml"));
const development = parse(read("podman-compose.dev.yaml"));

function host() {
  return {
    version: { Version: "5.4.2" },
    host: {
      arch: "amd64",
      networkBackend: "netavark",
      cgroupVersion: "v2",
      cgroupControllers: ["memory", "pids"],
      security: {
        rootless: true,
        seccompEnabled: true,
        apparmorEnabled: true,
        seccompProfilePath: "/usr/share/containers/seccomp.json",
      },
    },
  };
}
function container() {
  return [
    {
      Config: { User: "1000:1000" },
      HostConfig: {
        Privileged: false,
        ReadonlyRootfs: true,
        Memory: 1024,
        PidsLimit: 64,
        CapAdd: [],
        SecurityOpt: ["no-new-privileges", "seccomp=/usr/share/containers/seccomp.json"],
      },
      Mounts: [{ Type: "volume", Destination: "/frontend/.output", RW: false }],
    },
  ];
}

test("Podman production retains all pinned Directus, logging and private listener controls", () => {
  assertReleasePolicy(base, production);
  assert.match(read("podman/database/Containerfile"), /postgis\/postgis:17-3\.6@sha256:/);
  assert.match(read("podman/meilisearch/Containerfile"), /meilisearch:v1\.56\.2/);
  assert.match(read("podman/directus/RuntimeContainerfile"), /directus\/directus:11\.17\.4/);
  for (const service of ["db", "cache", "meilisearch"]) assert.equal(base.services[service].ports, undefined);
  assert.equal(production.services.directus.environment.SLK_STARTUP_SECURITY_CHECKS, "true");
  assert.equal(production.services.frontend.environment.NODE_ENV, "production");
  assert.equal(production.services.meilisearch.environment.MEILI_ENV, "production");
});

test("all Podman runtimes are non-root, capless, read-only, seccomp confined and bounded", () => {
  assert.deepEqual(
    Object.keys(base.services)
      .filter((name) => name !== "frontend-build")
      .sort(),
    [...podmanServices].sort(),
  );
  for (const [name, service] of Object.entries(base.services) as [string, Record<string, any>][]) {
    assert.match(service.user, /^[1-9]\d*:[1-9]\d*$/);
    assert.match(service.userns_mode, /^keep-id:uid=\d+,gid=\d+$/);
    assert.deepEqual(service.cap_drop, ["ALL"]);
    assert.equal(service.cap_add, undefined);
    assert.equal(service.read_only, name !== "frontend-build");
    assert.equal(service.privileged, undefined);
    assert.ok(service.security_opt.includes("no-new-privileges"));
    assert.ok(service.security_opt.some((value: string) => value.startsWith("seccomp=${SLK_PODMAN_SECCOMP:?")));
    assert.ok(!/unconfined|label=disable/.test(service.security_opt.join(" ")));
    assert.ok(service.mem_limit, name);
    assert.ok(service.pids_limit > 0, name);
    assert.equal(service.logging.driver, "journald");
    for (const mount of service.volumes ?? []) {
      assert.doesNotMatch(mount, /\.sock|podman\/data|core-storage/);
      if (mount.startsWith("./")) {
        assert.match(mount, /:ro,z$/);
        assert.doesNotMatch(mount, /:.*(?:\bU\b|\bZ\b)/);
      }
    }
    for (const mount of service.tmpfs) assert.match(mount, /nosuid,nodev,noexec,size=/);
  }
  assert.equal(base.networks.database.internal, true);
  assert.equal(base.networks.services.internal, true);
  assert.deepEqual(base.services.db.networks, ["database"]);
  assert.deepEqual(base.services.cache.networks, ["services"]);
  assert.deepEqual(base.services.meilisearch.networks, ["services"]);
  assert.ok(!base.services.frontend.networks.includes("database"));
  assert.deepEqual(base.services.maintenance.profiles, ["maintenance"]);
  assert.deepEqual(base.volumes.database, {});
  assert.deepEqual(base.volumes.search, {});
});

test("only the disposable frontend builder relaxes rootfs writes; runtime code never installs packages", () => {
  const builder = base.services["frontend-build"];
  assert.deepEqual(builder.profiles, ["build"]);
  assert.equal(builder.read_only, false);
  assert.equal(builder.ports, undefined);
  assert.deepEqual(builder.depends_on, {});
  assert.deepEqual(production.services["frontend-build"].environment, {
    ...production.services.frontend.environment,
    NODE_OPTIONS: "--max-old-space-size=3072",
  });
  assert.equal(production.services.frontend.environment.NODE_OPTIONS, undefined);
  assert.equal(builder.mem_limit, "${SLK_FRONTEND_BUILD_MEMORY_LIMIT:-4G}");
  assert.equal(builder.memswap_limit, "${SLK_FRONTEND_BUILD_SWAP_LIMIT:-8G}");
  assert.match(builder.command.join(" "), /npm ci --include=dev.*npm run build.*productionOutput.mts stamp/);
  assert.doesNotMatch(base.services.frontend.command.join(" "), /npm|build/);
  assert.match(base.services.frontend.command.join(" "), /productionOutput.mts verify/);
  assert.doesNotMatch(base.services.directus.command.join(" "), /npm ci/);
  assert.match(read("podman/directus/Containerfile"), /FROM localhost\/slk-podman-directus-runtime:local/);
  assert.match(read("podman/directus/Containerfile"), /^ARG SLK_DIRECTUS_EXTENSION_JOBS=1$/m);
  assert.match(
    read("podman/directus/Containerfile"),
    /node \/tmp\/extension-workspaces\.mts \/directus\/extensions "\$SLK_DIRECTUS_EXTENSION_JOBS"/,
  );
  assert.match(read(".containerignore"), /^!bin\/cli\/extension-workspaces\.ts$/m);
  assert.match(
    read("podman/directus/Containerfile"),
    /COPY .*bin\/cli\/extension-workspaces\.ts \/tmp\/extension-workspaces\.mts/,
  );
  assert.match(
    read("podman/directus/Containerfile"),
    /node \/tmp\/extension-workspaces\.mts [^\n]+\n\s*&& node \/directus\/cli\/scripts\/verifyExtensionBuild\.ts/,
  );
  assert.equal(base.services.directus.build.args.SLK_DIRECTUS_EXTENSION_JOBS, "${SLK_DIRECTUS_EXTENSION_JOBS:-1}");
  assert.equal(production.services.directus.build?.args?.SLK_DIRECTUS_EXTENSION_JOBS, undefined);
  assert.equal(
    development.services.directus.build.args.SLK_DIRECTUS_EXTENSION_JOBS,
    "${SLK_DIRECTUS_EXTENSION_JOBS:-8}",
  );
  assert.match(read("podman/directus/RuntimeContainerfile"), /FROM docker\.io\/directus\/directus:11\.17\.4\n/);
  assert.match(read(".containerignore"), /\*\*\/\.env\n/);
  assert.match(read(".containerignore"), /src\/directus\/uploads/);
  for (const service of Object.values(development.services) as Record<string, any>[])
    for (const port of service.ports ?? []) assert.match(port, /^127\.0\.0\.1:/);
});

test("host preflight fails closed for rootful, unconfined, legacy or undelegated Podman", () => {
  assert.equal(assertPodmanHost(host()), "/usr/share/containers/seccomp.json");
  for (const drift of [
    { security: { rootless: false } },
    { security: { seccompEnabled: false } },
    { security: { apparmorEnabled: false } },
    { security: { seccompProfilePath: "unconfined" } },
    { security: { seccompProfilePath: "/tmp/profile\r\n.json" } },
    { cgroupVersion: "v1" },
    { cgroupControllers: ["memory"] },
    { networkBackend: "cni" },
  ]) {
    const value = host();
    const { security, ...rest } = drift;
    Object.assign(value.host, rest);
    Object.assign(value.host.security, security);
    assert.throws(() => assertPodmanHost(value));
    value.version.Version = "4.9.3";
    assert.throws(() => assertPodmanHost(value, false, true), "The unsafe version override must retain host checks");
  }
  const future = host();
  future.version.Version = "10.0.0";
  assert.doesNotThrow(() => assertPodmanHost(future));
  const old = host();
  old.version.Version = "4.9.3";
  assert.throws(() => assertPodmanHost(old), /5.4/);
  assert.equal(assertPodmanHost(old, false, true), "/usr/share/containers/seccomp.json");
  assert.throws(() => assertPodmanHost(null));
});

test("inherited AppArmor rejects missing, spoofed, complain and untrusted policy evidence", () => {
  const valid = {
    label: "crun//&slk-rootless (mixed)",
    profiles: "other (complain)\nslk-rootless (enforce)\n",
    source: "maintained policy",
    expectedSource: "maintained policy",
    stat: { isFile: () => true, uid: 0, mode: 0o644 },
  };
  assert.doesNotThrow(() => assertInheritedAppArmor(valid));
  assert.doesNotThrow(() => assertAppArmorLabel("slk-rootless (enforce)"));
  for (const label of ["unconfined", "slk-rootless (complain)", "fake-slk-rootless (enforce)", "crun (enforce)"])
    assert.throws(() => assertInheritedAppArmor({ ...valid, label }));
  for (const profiles of ["", "slk-rootless (complain)", "fake-slk-rootless (enforce)"])
    assert.throws(() => assertInheritedAppArmor({ ...valid, profiles }));
  assert.throws(() => assertInheritedAppArmor({ ...valid, source: "changed policy" }));
  for (const stat of [
    { ...valid.stat, isFile: () => false },
    { ...valid.stat, uid: 1000 },
    { ...valid.stat, mode: 0o664 },
    { ...valid.stat, mode: 0o646 },
  ])
    assert.throws(() => assertInheritedAppArmor({ ...valid, stat }));
  const ubuntu = host();
  ubuntu.host.security.apparmorEnabled = false;
  assert.throws(() => assertPodmanHost(ubuntu));
  assert.doesNotThrow(() => assertPodmanHost(ubuntu, true));
  ubuntu.host.security.rootless = false;
  assert.throws(() => assertPodmanHost(ubuntu, true), /Rootless/);
});

test("production rejects missing effective LSM; a verified development AppArmor host still enforces seccomp and rootless mode", () => {
  const value = host();
  value.host.security.apparmorEnabled = false;
  assert.throws(() => assertPodmanHost(value), /AppArmor or SELinux/);
  assert.doesNotThrow(() => assertPodmanHost(value, true));
  value.host.security.seccompEnabled = false;
  assert.throws(() => assertPodmanHost(value, true), /seccomp/);
});

test("seccomp selection rejects allow-default, disabled and empty profiles", () => {
  const profile = {
    defaultAction: "SCMP_ACT_ERRNO",
    syscalls: [{ action: "SCMP_ACT_ALLOW", names: ["read", "write", "clone"] }],
  };
  assert.doesNotThrow(() => assertSeccompProfile(profile));
  for (const value of [null, {}, { ...profile, defaultAction: "SCMP_ACT_ALLOW" }, { ...profile, syscalls: [] }])
    assert.throws(() => assertSeccompProfile(value));
});

test("production audit rejects permission drift and unexpected writable mounts without logging inspect secrets", () => {
  assert.doesNotThrow(() => assertPodmanContainer(container(), "frontend"));
  for (const drift of [
    { Privileged: true },
    { ReadonlyRootfs: false },
    { Memory: 0 },
    { PidsLimit: -1 },
    { NetworkMode: "host" },
    { PidMode: "host" },
    { IpcMode: "host" },
    { CapAdd: ["SYS_ADMIN"] },
    { SecurityOpt: ["seccomp=unconfined"] },
    { SecurityOpt: ["no-new-privileges", "seccomp=/safe", "label=disable"] },
  ]) {
    const value = container();
    Object.assign(value[0]!.HostConfig, drift);
    assert.throws(() => assertPodmanContainer(value, "frontend"));
  }
  const root = container();
  root[0]!.Config.User = "0:0";
  assert.throws(() => assertPodmanContainer(root, "frontend"), /user/);
  for (const mount of [
    { Type: "bind", Destination: "/source", RW: true },
    { Type: "bind", Destination: "/run/podman/podman.sock", RW: false },
    { Type: "volume", Destination: "/frontend/.output", RW: true },
  ]) {
    const value = container();
    value[0]!.Mounts = [mount];
    assert.throws(() => assertPodmanContainer(value, "frontend"));
  }
  const wrapper = read("bin/cli/stack.ts");
  assert.match(wrapper, /--in-pod=false/);
  assert.match(read("bin/cli/podman-local.mjs"), /--remote=false/);
  assert.doesNotMatch(wrapper, /\bpodman (?:build|ps|inspect|exec) /);
  assert.match(wrapper, /Stop frontend before preparing/);
  assert.match(wrapper, /\^Seccomp:/);
  assert.match(wrapper, /\^CapBnd:/);
  assert.doesNotMatch(wrapper, /logs --tail|down -v|chmod 777|prune -[af]/);
  assert.ok(wrapper.includes("await audit(rt)") && wrapper.includes('"stop", "maintenance"'));
});

test("derived seccomp blocks namespace creation and kernel attack surfaces while preserving threads and libc fallback", () => {
  const upstream = {
    defaultAction: "SCMP_ACT_ERRNO",
    syscalls: [
      { names: ["read", "write", "clone", "clone3", "unshare", "io_uring_setup"], action: "SCMP_ACT_ALLOW" },
      { names: ["bpf"], action: "SCMP_ACT_ALLOW", includes: { caps: ["CAP_SYS_ADMIN"] } },
    ],
  };
  const profile = hardenedPodmanSeccomp(upstream);
  assert.equal(upstream.syscalls[0]!.names.includes("unshare"), true);
  const rules = profile.syscalls as {
    names: string[];
    action: string;
    errnoRet?: number;
    args?: { index: number; value: number; valueTwo: number; op: string }[];
  }[];
  const syscall = (name: string) => rules.filter((rule) => rule.names.includes(name));
  for (const name of blockedPodmanSyscalls) {
    assert.equal(syscall(name).length, 1);
    assert.equal(syscall(name)[0]!.action, "SCMP_ACT_ERRNO");
    assert.equal(syscall(name)[0]!.errnoRet, 1);
  }
  for (const name of ["clone3", "io_uring_setup", "io_uring_enter", "io_uring_register"])
    assert.equal(syscall(name)[0]!.errnoRet, 38);
  assert.equal(syscall("read")[0]!.action, "SCMP_ACT_ALLOW");
  assert.equal(syscall("clone").length, 1);
  const flags = syscall("clone")[0]!.args![0]!;
  assert.equal(flags.op, "SCMP_CMP_MASKED_EQ");
  assert.equal(flags.index, 0);
  assert.equal(0x3d0f00 & flags.value, 0, "pthread flags must work");
  for (const namespace of [0x80, 0x20000, 0x2000000, 0x4000000, 0x8000000, 0x10000000, 0x20000000, 0x40000000])
    assert.notEqual(namespace & flags.value, 0, "nested namespace must be blocked");
});

test("private environment files cannot expose credentials through shared modes or symlinks", () => {
  const stat = { isFile: () => true, mode: 0o100600, uid: 1000 };
  assert.doesNotThrow(() => assertPrivatePodmanFile(stat, 1000));
  for (const drift of [{ mode: 0o100644 }, { mode: 0o100700 }, { mode: 0o100660 }, { uid: 0 }, { isFile: () => false }])
    assert.throws(() => assertPrivatePodmanFile({ ...stat, ...drift }, 1000));
});

function wrapperFixture(t: { after: (callback: () => void) => void }) {
  const directory = mkdtempSync(join(tmpdir(), "slk-podman-wrapper-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  for (const folder of [
    "bin/lib",
    "bin/cli",
    "tools",
    "runtime",
    "podman/database",
    "podman/meilisearch",
    "podman/maintenance",
    "src/directus/cli",
    "src/frontend",
    "src/frontend/shared",
  ])
    mkdirSync(join(directory, folder), { recursive: true, mode: 0o700 });
  cpSync(fileURLToPath(new URL("../../../bin/cli", import.meta.url)), join(directory, "bin/cli"), { recursive: true });
  for (const file of [
    "bin/slk",
    "bin/package.json",
    "bin/lib/podman-security.ts",
    "bin/lib/podman-environment.ts",
    "bin/lib/maintenance-meta.ts",
    "bin/lib/portable-backup.ts",
    "bin/lib/container-environment.ts",
    "bin/lib/cms-origin.ts",
    "bin/lib/database-settings.ts",
    "src/directus/cli/package.json",
    "src/frontend/shared/runtimeEnvironment.mts",
  ])
    copyFileSync(fileURLToPath(new URL("../../../" + file, import.meta.url)), join(directory, file));
  for (const file of ["podman/database/.env", "podman/meilisearch/.env", "src/directus/.env", "src/frontend/.env"])
    writeFileSync(join(directory, file), "PROBE=not-a-credential\n", { mode: 0o600 });
  writeFileSync(join(directory, "src/directus/.env"), `CLI_DIRECTUS_STATIC_TOKEN=${"d".repeat(64)}\n`, { mode: 0o600 });
  symlinkSync(
    fileURLToPath(new URL("../../../src/directus/cli/node_modules", import.meta.url)),
    join(directory, "src/directus/cli/node_modules"),
    "dir",
  );
  symlinkSync(
    fileURLToPath(new URL("../../../bin/node_modules", import.meta.url)),
    join(directory, "bin/node_modules"),
    "dir",
  );
  const profile = join(directory, "seccomp.json");
  writeFileSync(
    profile,
    JSON.stringify({
      defaultAction: "SCMP_ACT_ERRNO",
      syscalls: [{ names: ["read", "write"], action: "SCMP_ACT_ALLOW" }],
    }),
    { mode: 0o600 },
  );
  const info = host();
  info.host.security.seccompProfilePath = profile;
  writeFileSync(join(directory, "host.json"), JSON.stringify(info));
  const tools: Record<string, string> = {
    git: '#!/bin/sh\ncase "$*" in pull|submodule*) exit 0 ;; esac\nexit 1\n',
    podman: `#!/bin/sh
printf '%s\n' "$*" >> "$PROBE_ROOT/engine-calls"
case "$*" in
 *secret*inspect*) exit 1 ;;
 *secret*create*) cat >> "$PROBE_ROOT/secret-input"; exit 0 ;;
 *info*) cat "$PROBE_ROOT/host.json" ;;
 *" ps "*) if [ "$PROBE_RUNNING" = yes ]; then echo active-frontend; fi ;;
esac
`,
    "podman-compose": `#!/bin/sh
if [ "$#" = 1 ] && [ "$1" = --version ]; then echo 'podman-compose version 1.6.0'; exit 0; fi
for descriptor in /proc/self/fd/*; do
  target=$(readlink "$descriptor" || true)
  case "$target" in *.lock) echo 'lock descriptor inherited' >&2; exit 91 ;; esac
done
printf '%s\n' "$*" >> "$PROBE_ROOT/calls"
case "$*" in
 *bootstrapState.ts*) exit "\${PROBE_SCHEMA_STATUS:-0}" ;;
 *bootstrapConfiguration.ts*) exit "\${PROBE_IMPORT_STATUS:-23}" ;;
esac
case "$*" in *provisionTranslationWorker.ts*) cat > "$PROBE_ROOT/worker-input"; if [ "$PROBE_WORKER_STATUS" != 0 ]; then exit "$PROBE_WORKER_STATUS"; fi; echo "CONTENT_TRANSLATION_WORKER_TOKEN=$(printf '%064d' 0)" ;; esac
case "$*" in *provisionServiceUsers.ts*)
 if [ "$PROBE_SERVICE_STATUS" != 0 ]; then exit "$PROBE_SERVICE_STATUS"; fi
 for key in DIRECTUS_FRONTEND_SERVER_TOKEN DIRECTUS_FRONTEND_PUBLIC_TOKEN DIRECTUS_PREVIEW_TOKEN; do echo "$key=$(printf '%064d' 0)"; done ;;
esac
`,
    curl: '#!/bin/sh\nprintf "%s\\n" "$*" >> "$PROBE_ROOT/readiness-calls"\nexit 0\n',
  };
  for (const [name, code] of Object.entries(tools)) {
    writeFileSync(join(directory, "tools", name), code);
    chmodSync(join(directory, "tools", name), 0o700);
  }
  writeFileSync(join(directory, "calls"), "");
  writeFileSync(join(directory, "engine-calls"), "");
  writeFileSync(join(directory, "secret-input"), "");
  const invoke = (
    args: string[],
    running = "no",
    importFailure = true,
    workerFailure = false,
    options: {
      environment?: "development" | "production";
      unsafeSkipVersionCheck?: boolean;
      missingSchema?: boolean;
      serviceFailure?: boolean;
      command?: "deploy";
    } = {},
  ) =>
    spawnSync(
      process.execPath,
      [
        "bin/slk",
        options.command ?? "stack",
        args[0]!,
        "--env",
        options.environment ?? "production",
        ...(options.unsafeSkipVersionCheck ? ["--unsafe-skip-podman-version-check"] : []),
        ...(args[0] === "compose" ? ["--"] : []),
        ...args.slice(1),
      ],
      {
        cwd: directory,
        encoding: "utf8",
        timeout: 20_000,
        env: {
          ...process.env,
          PATH: join(directory, "tools") + ":" + process.env.PATH,
          PROBE_ROOT: directory,
          PROBE_RUNNING: running,
          PROBE_IMPORT_STATUS: importFailure ? "23" : "0",
          PROBE_SCHEMA_STATUS: options.missingSchema ? "26" : "0",
          PROBE_WORKER_STATUS: workerFailure ? "24" : "0",
          PROBE_SERVICE_STATUS: options.serviceFailure ? "25" : "0",
          XDG_RUNTIME_DIR: join(directory, "runtime"),
          XDG_STATE_HOME: join(directory, "state"),
          SLK_PODMAN_PROJECT: "slk-test",
          SLK_PODMAN_TAG: "local",
          SLK_PODMAN_WEB_PORT: "9000",
          SLK_PODMAN_CMS_PORT: "9001",
          SLK_PODMAN_MAINTENANCE_PORT: "9090",
          CONTAINER_HOST: "",
          CONTAINER_CONNECTION: "",
          SLK_PODMAN_DB_ENV_FILE: "",
          SLK_PODMAN_MEILI_ENV_FILE: "",
          SLK_PODMAN_DIRECTUS_ENV_FILE: "",
          SLK_PODMAN_FRONTEND_ENV_FILE: "",
        },
      },
    );
  return {
    invoke,
    directory,
    calls: () => readFileSync(join(directory, "calls"), "utf8"),
    engineCalls: () => readFileSync(join(directory, "engine-calls"), "utf8"),
    secretInput: () => readFileSync(join(directory, "secret-input"), "utf8"),
  };
}

test("unsupported Podman prints the safe host preflight reason and never starts a build", (t) => {
  const fixture = wrapperFixture(t);
  const info = host();
  info.version.Version = "4.9.3";
  writeFileSync(join(fixture.directory, "host.json"), JSON.stringify(info));
  const result = fixture.invoke(["build"]);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Podman 5\.4 or newer is required/);
  assert.match(result.stderr, /Podman host preflight failed \(exit 1\)/);
  assert.doesNotMatch(result.stderr, /MODULE_TYPELESS_PACKAGE_JSON|not-a-credential/);
  assert.doesNotMatch(fixture.engineCalls(), / build /);
});

test("unsafe development build and startup preserve the explicit version override across the lock subprocess", (t) => {
  const fixture = wrapperFixture(t);
  const info = host();
  info.version.Version = "4.9.3";
  info.host.security.seccompProfilePath = join(fixture.directory, "seccomp.json");
  writeFileSync(join(fixture.directory, "host.json"), JSON.stringify(info));
  const options = { environment: "development" as const, unsafeSkipVersionCheck: true };
  for (const args of [["build"], ["start", "--import"], ["compose", "exec", "-T", "directus", "node", "--version"]]) {
    const result = fixture.invoke(args, "no", false, false, options);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /UNSAFE development: skipping the Podman version check/);
    assert.doesNotMatch(result.stderr + result.stdout, /not-a-credential/);
  }
  assert.match(fixture.engineCalls(), / build /);
  assert.match(fixture.calls(), /--force-recreate frontend/);
  assert.match(fixture.calls(), /exec -T directus \/usr\/local\/bin\/slk-env --keep= node --version/);
  const normal = fixture.invoke(["doctor"], "no", false, false, { environment: "development" });
  assert.equal(normal.status, 1);
  assert.match(normal.stderr, /Podman 5\.4 or newer is required/);
});

test("production rejects the unsafe version override before invoking Podman", (t) => {
  const fixture = wrapperFixture(t);
  const result = fixture.invoke(["build"], "no", false, false, { unsafeSkipVersionCheck: true });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /only allowed with --env development/);
  assert.equal(fixture.engineCalls(), "");
  assert.equal(fixture.calls(), "");
});

test("image builds need no private runtime files or mounts; startup and doctor still require them", (t) => {
  for (const environment of ["development", "production"] as const) {
    const fixture = wrapperFixture(t);
    for (const file of ["podman/database/.env", "podman/meilisearch/.env", "src/directus/.env", "src/frontend/.env"])
      rmSync(join(fixture.directory, file));
    // Runtime storage state must not affect image builds or trigger Compose config reads.
    mkdirSync(join(fixture.directory, "podman/core-storage"));
    writeFileSync(join(fixture.directory, `podman/core-storage/${environment}.compose.json`), "private-storage-canary");
    const options = { environment };
    const build = fixture.invoke(["build"], "no", false, false, options);
    assert.equal(build.status, 0, build.stderr);
    assert.match(fixture.engineCalls(), / build /);
    assert.match(fixture.calls(), /--profile maintenance build db meilisearch maintenance directus frontend/);
    assert.doesNotMatch(fixture.calls(), /environment\.compose|storage\.compose|\bconfig\b/);
    assert.doesNotMatch(build.stdout + build.stderr + fixture.calls(), /private-storage-canary|not-a-credential/);
    assert.throws(() => readFileSync(join(fixture.directory, "runtime/slk-podman/slk-test.environment.compose.json")), {
      code: "ENOENT",
    });
    const calls = fixture.calls();
    for (const action of ["start", "doctor"]) {
      const result = fixture.invoke([action], "no", false, false, options);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /Database environment file: missing or unreadable/);
      assert.match(result.stderr, /Podman environment preflight failed/);
      assert.equal(fixture.calls(), calls);
    }
  }
});

test("failed Podman imports leave maintenance active and never prepare or restart the frontend", (t) => {
  const fixture = wrapperFixture(t);
  const result = fixture.invoke(["start", "--import"]);
  assert.equal(result.status, 23, result.stderr);
  const calls = fixture.calls();
  assert.doesNotMatch(fixture.engineCalls() + calls + result.stderr + result.stdout, /not-a-credential/);
  assert.doesNotMatch(fixture.engineCalls(), /secret create/);
  assert.match(calls, /--profile maintenance up -d --no-build maintenance/);
  assert.match(calls, /stop frontend/);
  assert.match(
    calls,
    /run --rm --no-deps --entrypoint \/usr\/local\/bin\/slk-env directus node \/directus\/cli\/bootstrapConfiguration.ts/,
  );
  assert.doesNotMatch(calls, /stop maintenance|frontend-build|--force-recreate frontend/);
});

test("development deploy updates import Directus YAML before starting the updated frontend", (t) => {
  for (const importFailure of [false, true]) {
    const fixture = wrapperFixture(t);
    const result = fixture.invoke(["update"], "no", importFailure, false, {
      command: "deploy",
      environment: "development",
    });
    const calls = fixture.calls();
    assert.match(
      calls,
      /run --rm --no-deps --entrypoint \/usr\/local\/bin\/slk-env directus node \/directus\/cli\/bootstrapConfiguration.ts/,
    );
    assert.doesNotMatch(calls, /bootstrapState\.ts/);
    assert.equal(result.status, importFailure ? 23 : 0, result.stderr);
    if (importFailure) assert.doesNotMatch(calls, /--force-recreate frontend/);
    else assert.match(calls, /bootstrapConfiguration\.ts[\s\S]*--force-recreate frontend/);
  }
});

test("production CMS restarts recreate the env mounts while data services retain their containers", (t) => {
  const fixture = wrapperFixture(t);
  const result = fixture.invoke(["restart", "directus", "cache"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(fixture.calls(), /restart cache/);
  assert.match(fixture.calls(), /up -d --no-build --no-deps --force-recreate directus/);
  assert.doesNotMatch(fixture.calls(), /--force-recreate (?:cache|db|meilisearch|frontend)/);
});

test("Podman prepare refuses to mutate an active frontend release", (t) => {
  const fixture = wrapperFixture(t);
  const result = fixture.invoke(["prepare"], "yes");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /live artifacts must not be overwritten/);
  assert.equal(fixture.calls(), "");
});

test("runtime mounts contain paths only and the builder receives no private mounts", () => {
  const paths = {
    db: "/private/db.env",
    meilisearch: "/private/search.env",
    directus: "/private/cms.env",
    frontend: "/private/web.env",
  };
  const plan = podmanEnvironmentPlan(paths, true);
  assert.equal(plan.services["frontend-build"], undefined);
  assert.ok(plan.services.frontend!.volumes.includes("/private/web.env:/frontend/.env:ro,z"));
  assert.ok(plan.services.directus!.volumes.includes("/private/cms.env:/run/slk-env/directus.env:ro,z"));
  assert.ok(plan.services.directus!.volumes.every((mount) => !mount.includes(":/directus/.env:")));
  assert.equal(
    plan.services.frontend!.environment.SLK_ENV_FILES,
    "/run/slk-env/frontend.env:/run/slk-env/meilisearch.env",
  );
  assert.ok(plan.services.directus!.environment.SLK_ENV_LOCKED_KEYS?.includes("CACHE_ENABLED"));
  assert.ok(plan.services.directus!.environment.SLK_ENV_LOCKED_KEYS?.includes("SLK_STARTUP_SECURITY_CHECKS"));
  for (const [name, service] of Object.entries(plan.services)) {
    assert.ok(service.volumes.every((mount) => mount.endsWith(":ro,z")));
    assert.deepEqual(
      Object.keys(service.environment).sort(),
      name === "frontend" || name === "directus"
        ? ["SLK_DEPLOYMENT_TARGET", "SLK_ENV_FILES", "SLK_ENV_LOCKED_KEYS"]
        : ["SLK_ENV_FILES", "SLK_ENV_LOCKED_KEYS"],
    );
  }
  assert.equal(plan.services.frontend!.environment.SLK_DEPLOYMENT_TARGET, "production");
  assert.equal(
    podmanEnvironmentPlan(paths, true, "staging").services.frontend!.environment.SLK_DEPLOYMENT_TARGET,
    "staging",
  );
  assert.ok(plan.services.frontend!.environment.SLK_ENV_LOCKED_KEYS?.includes("SLK_DEPLOYMENT_TARGET"));
  assert.equal(plan.services.directus!.environment.SLK_DEPLOYMENT_TARGET, "production");
  assert.ok(plan.services.directus!.environment.SLK_ENV_LOCKED_KEYS?.includes("SLK_DEPLOYMENT_TARGET"));
  for (const target of ["staging", "future", "development"])
    assert.equal(
      podmanEnvironmentPlan(paths, true, target).services.directus!.environment.SLK_DEPLOYMENT_TARGET,
      target,
    );
  assert.equal(
    podmanEnvironmentPlan(paths, false, "production").services.directus!.environment.SLK_DEPLOYMENT_TARGET,
    "development",
  );
});

test("managed runtime controls are declared in their Compose environments", () => {
  for (const service of Object.keys(managedPodmanEnvironment) as (keyof typeof managedPodmanEnvironment)[]) {
    assert.equal(base.services[service].env_file, undefined);
    for (const key of managedPodmanEnvironment[service])
      assert.ok(key in (base.services[service].environment ?? {}), key);
    for (const key of managedPodmanProductionEnvironment[service])
      assert.ok(key in (production.services[service]?.environment ?? {}), key);
    for (const key of managedPodmanDevelopmentEnvironment[service])
      assert.ok(key in (development.services[service]?.environment ?? {}), key);
  }
});

test("development logs mail through the mounted-env override without changing production mail transport", () => {
  const paths = {
    db: "/private/db.env",
    meilisearch: "/private/search.env",
    directus: "/private/cms.env",
    frontend: "/private/web.env",
  };
  const dev = podmanEnvironmentPlan(paths, false).services.directus!.environment;
  assert.equal(development.services.directus.environment.EMAIL_TRANSPORT, "sendmail");
  assert.equal(development.services.directus.environment.EMAIL_SENDMAIL_PATH, "/directus/cli/logEmail.ts");
  assert.ok(dev.SLK_ENV_LOCKED_KEYS?.split(",").includes("EMAIL_SENDMAIL_PATH"));
  assert.equal(development.services.directus.environment.CONFIG_PATH, "/directus/.tmp/development.env");
  assert.ok(dev.SLK_ENV_LOCKED_KEYS?.split(",").includes("EMAIL_TRANSPORT"));
  assert.ok(dev.SLK_ENV_LOCKED_KEYS?.split(",").includes("CONFIG_PATH"));
  assert.match(development.services.directus.entrypoint.join(" "), /umask 077/);
  assert.match(development.services.directus.entrypoint.join(" "), /exec "\$\$@"/);
  const prod = podmanEnvironmentPlan(paths, true).services.directus!.environment;
  const sink = base.services.directus.environment.SMTP_SIMULATED_MAIL_ADDRESS;
  assert.equal(sink, "accounts+staging@stadt-land-klima.de");
  assert.ok(read("src/directus/.env.example").includes("SMTP_SIMULATED_MAIL_ADDRESS=" + sink));
  for (const plan of [dev, prod])
    assert.ok(!plan.SLK_ENV_LOCKED_KEYS?.split(",").includes("SMTP_SIMULATED_MAIL_ADDRESS"));
  assert.ok(!prod.SLK_ENV_LOCKED_KEYS?.split(",").includes("EMAIL_TRANSPORT"));
  assert.ok(!prod.SLK_ENV_LOCKED_KEYS?.split(",").includes("CONFIG_PATH"));
  assert.equal(production.services.directus.environment.EMAIL_TRANSPORT, undefined);
});

test("prepare-only retains maintenance and never touches the frontend artifact", (t) => {
  const fixture = wrapperFixture(t);
  const result = fixture.invoke(["start", "--prepare-only"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(fixture.calls(), /stop frontend/);
  assert.match(fixture.calls(), /--force-recreate directus/);
  assert.doesNotMatch(fixture.calls(), /frontend-build|--force-recreate frontend|stop maintenance/);
});

test("compose exec reloads mounts and preserves explicit per-command environment overrides", (t) => {
  const fixture = wrapperFixture(t);
  const result = fixture.invoke([
    "compose",
    "exec",
    "-T",
    "-e",
    "DIRECTUS_URL=http://127.0.0.1:8055",
    "directus",
    "node",
    "cli/task.ts",
  ]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(fixture.calls(), /directus \/usr\/local\/bin\/slk-env --keep=DIRECTUS_URL node cli\/task.ts/);
  assert.doesNotMatch(fixture.calls(), /not-a-credential/);
});

test("restart recreates frontend mounts without building or replacing output", (t) => {
  const fixture = wrapperFixture(t);
  const result = fixture.invoke(["restart", "frontend"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(fixture.calls(), /stop frontend/);
  assert.match(fixture.calls(), /--force-recreate frontend/);
  assert.doesNotMatch(fixture.calls(), /frontend-build|\sbuild\s|productionOutput/);
});

test("production restart reconciles the translation identity before frontend startup; staging skips it", (t) => {
  const fixture = wrapperFixture(t);
  const path = join(fixture.directory, "src/frontend/.env");
  const settings = `DEEPL_API_KEY=private-provider-canary\nCONTENT_TRANSLATION_ENABLED=true\nCONTENT_TRANSLATION_GENERATION_ENABLED=true\nCONTENT_TRANSLATION_WORKER_TOKEN=${"a".repeat(64)}\n`;
  writeFileSync(path, settings);
  const result = fixture.invoke(["restart", "frontend"]);
  assert.equal(result.status, 0, result.stderr);
  const calls = fixture.calls();
  assert.ok(calls.indexOf("stop frontend") < calls.indexOf("provisionTranslationWorker.ts"));
  assert.ok(calls.indexOf("provisionTranslationWorker.ts") < calls.indexOf("--force-recreate frontend"));
  assert.equal(readFileSync(join(fixture.directory, "worker-input"), "utf8"), "a".repeat(64));
  assert.doesNotMatch(calls + result.stdout + result.stderr, /private-provider-canary|a{64}/);
  writeFileSync(path, settings + "SLK_DEPLOYMENT_TARGET=staging\n");
  writeFileSync(join(fixture.directory, "calls"), "");
  assert.equal(fixture.invoke(["restart", "frontend"]).status, 0);
  assert.doesNotMatch(fixture.calls(), /provisionTranslationWorker/);
});

test("private YAML setup precedes the checked full CMS and never publishes helper ports", (t) => {
  const fixture = wrapperFixture(t);
  const result = fixture.invoke(["start", "--import", "--prepare-only"], "no", false);
  assert.equal(result.status, 0, result.stderr);
  const calls = fixture.calls();
  assert.ok(calls.indexOf("bootstrapConfiguration.ts") < calls.indexOf("--force-recreate directus"));
  assert.doesNotMatch(calls, /--service-ports|SLK_STARTUP_SECURITY_CHECKS=false|stop maintenance/);
});

test("normal startup checks the imported schema before custom migrations and stops on missing application tables", (t) => {
  const fixture = wrapperFixture(t);
  const result = fixture.invoke(["start"], "no", false, false, { missingSchema: true });
  assert.equal(result.status, 26, result.stderr);
  assert.match(fixture.calls(), /bootstrapState\.ts/);
  assert.doesNotMatch(fixture.calls(), /--force-recreate directus|--force-recreate frontend|stop maintenance/);
});

test("development provisions private website identities before frontend start and restart, and blocks failed setup", (t) => {
  const fixture = wrapperFixture(t);
  for (const action of ["start", "restart"]) {
    writeFileSync(join(fixture.directory, "calls"), "");
    const result = fixture.invoke(action === "start" ? [action] : [action, "frontend"], "no", false, false, {
      environment: "development",
    });
    assert.equal(result.status, 0, result.stderr);
    const calls = fixture.calls();
    assert.ok(calls.indexOf("provisionServiceUsers.ts") >= 0);
    assert.ok(calls.indexOf("provisionServiceUsers.ts") < calls.indexOf("--force-recreate frontend"));
    assert.doesNotMatch(calls + result.stdout + result.stderr, /d{64}|0{64}/);
    const readiness = readFileSync(join(fixture.directory, "readiness-calls"), "utf8");
    assert.match(readiness, /http:\/\/127\.0\.0\.1:9000\/api\/public\/site-layout/);
    assert.match(readiness, /http:\/\/127\.0\.0\.1:9000\/api\/public\/catalogs/);
  }
  writeFileSync(join(fixture.directory, "calls"), "");
  const failed = fixture.invoke(["start"], "no", false, false, { environment: "development", serviceFailure: true });
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /Development service-user provisioning failed/);
  assert.doesNotMatch(fixture.calls(), /--force-recreate frontend/);
});

test("failed translation provisioning after YAML import retains maintenance and blocks frontend startup", (t) => {
  const fixture = wrapperFixture(t);
  writeFileSync(
    join(fixture.directory, "src/frontend/.env"),
    "DEEPL_API_KEY=private-canary\nCONTENT_TRANSLATION_ENABLED=true\nCONTENT_TRANSLATION_GENERATION_ENABLED=true\n",
  );
  const result = fixture.invoke(["start", "--import"], "no", false, true);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Translation worker provisioning failed/);
  const calls = fixture.calls();
  assert.ok(calls.indexOf("bootstrapConfiguration.ts") < calls.indexOf("provisionTranslationWorker.ts"));
  assert.doesNotMatch(calls, /frontend-build|--force-recreate frontend|stop maintenance/);
  assert.doesNotMatch(calls + result.stderr, /private-canary/);
});

test("release build failures preserve the live application and only staging can activate without a backup", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "slk-release-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const tools = join(directory, "tools");
  const repo = join(directory, "repo");
  mkdirSync(tools);
  mkdirSync(join(repo, "bin"), { recursive: true });
  mkdirSync(join(repo, "podman/release"), { recursive: true });
  const script = join(repo, "podman/release/run.sh");
  copyFileSync(new URL("../../../podman/release/run.sh", import.meta.url), script);
  chmodSync(script, 0o700);
  const calls = join(directory, "calls");
  mkdirSync(join(repo, "bin/lib"), { recursive: true });
  mkdirSync(join(repo, "bin/cli"), { recursive: true });
  for (const name of ["host-environment.ts", "release-reads.ts", "process.ts"])
    copyFileSync(new URL("../../cli/" + name, import.meta.url), join(repo, "bin/cli", name));
  symlinkSync(
    fileURLToPath(new URL("../../lib/podman-environment.ts", import.meta.url)),
    join(repo, "bin/lib/podman-environment.ts"),
  );
  copyFileSync(new URL("../../lib/podman-security.ts", import.meta.url), join(repo, "bin/lib/podman-security.ts"));
  copyFileSync(new URL("../../package.json", import.meta.url), join(repo, "bin/package.json"));
  symlinkSync(fileURLToPath(new URL("../../node_modules", import.meta.url)), join(repo, "bin/node_modules"), "dir");
  writeFileSync(
    join(repo, "bin/lib/maintenance-meta.ts"),
    'import {writeFileSync} from "node:fs";writeFileSync(process.argv[2]!,"// fixture metadata\\n");',
  );
  writeFileSync(
    join(repo, "bin/slk"),
    `#!/bin/sh
command=$2; shift 2
if [ "$1" = --env ]; then shift 2; fi
if [ "$1" = -- ]; then shift; fi
set -- production "$command" "$@"
for descriptor in /proc/self/fd/*; do
  target=$(readlink "$descriptor" || true)
  case "$target" in *.lock) echo 'lock descriptor inherited' >&2; exit 91 ;; esac
done
printf '%s:%s\n' "$SLK_PODMAN_TAG" "$*" >> "$RELEASE_PROBE_CALLS"
case "$*" in
  *'isAllowedSensitiveAccessor'*) if [ "$RELEASE_PROBE_OLD_GUARD" = 1 ]; then exit 38; fi ;;
  *'productionOutput.mts verify'*) if [ "$RELEASE_PROBE_FAIL_VERIFY" = 1 ]; then exit 37; fi ;;
  *'--profile maintenance build '*) if [ "$RELEASE_PROBE_ALLOW_MAINTENANCE" != 1 ]; then exit 33; fi ;;
  *'up -d --no-build --no-deps directus'*) if [ \"$RELEASE_PROBE_ALLOW_START\" != 1 ]; then exit 34; fi ;;
  *'production audit'*) if [ "$RELEASE_PROBE_FAIL_AUDIT" = 1 ]; then exit 36; fi ;;
esac
`,
    { mode: 0o700 },
  );
  writeFileSync(
    join(tools, "git"),
    `#!/bin/sh
case "$*" in 'rev-parse HEAD') echo deadbeef00000000000000000000000000000000 ;; esac
`,
    { mode: 0o700 },
  );
  writeFileSync(
    join(tools, "id"),
    `#!/bin/sh
echo 1000
`,
    { mode: 0o700 },
  );
  writeFileSync(
    join(tools, "stat"),
    `#!/bin/sh
case "$*" in *host.env*) echo 600:1000 ;; *) echo 700:1000 ;; esac
`,
    { mode: 0o700 },
  );
  const config = join(directory, "host.env");
  writeFileSync(config, "SLK_PODMAN_PROJECT=slk-test\nSLK_PODMAN_TAG=release-b477ac14\n", { mode: 0o600 });
  const runtime = join(directory, "runtime");
  mkdirSync(join(runtime, "slk-podman"), { recursive: true });
  const env = {
    ...process.env,
    HOME: directory,
    PATH: tools + ":" + process.env.PATH,
    XDG_RUNTIME_DIR: runtime,
    SLK_PODMAN_PROJECT: "slk-test",
    RELEASE_PROBE_CALLS: calls,
  };
  const run = (action: string, allowStart = false, failAudit = false, brokenRead = false) =>
    spawnSync("bash", [script, config, action, "release-deadbeef", "release-b477ac14"], {
      env: {
        ...env,
        SLK_DEPLOYMENT_TARGET: "staging",
        RELEASE_PROBE_BROKEN_READ: brokenRead ? "1" : "0",
        RELEASE_PROBE_ALLOW_START: allowStart ? "1" : "0",
        RELEASE_PROBE_FAIL_AUDIT: failAudit ? "1" : "0",
      },
      encoding: "utf8",
    });
  assert.equal(run("stage").status, 33);
  assert.doesNotMatch(readFileSync(calls, "utf8"), /stop|up -d|import-all/);
  const state = join(directory, ".local/state/slk-releases/release-deadbeef");
  const staged = parse(readFileSync(join(state, "stage.yaml"), "utf8"));
  assert.deepEqual(staged.services.frontend.volumes, ["staged-output:/frontend/.output:ro,U"]);
  assert.deepEqual(staged.services["frontend-build"].volumes, ["staged-output:/release:U"]);
  writeFileSync(join(state, "stage.ok"), "");
  assert.equal(run("activate").status, 1);
  assert.doesNotMatch(readFileSync(calls, "utf8"), /stop|up -d|import-all/);
  writeFileSync(join(state, "backup.verified"), "fixture backup");
  writeFileSync(
    join(tools, "podman"),
    `#!/bin/sh
case "$*" in
  *'volume create'*) echo 'volume already exists' >&2; exit 125 ;;
  *'ps -aq'*) echo probe-container ;;
esac
`,
    { mode: 0o700 },
  );
  writeFileSync(
    join(tools, "curl"),
    `#!/bin/sh
case "$*" in
  *'/api/public/pages/index'*) echo '{"page":{"id":"homepage"}}' ;;
  *'/api/public/blocks'*) echo '{"blocks":[]}' ;;
  *'--write-out'*'/api/public/site-layout') echo '{"pages":[{}]}'; echo 200 ;;
  *'--write-out'*'/api/org-members') echo '[{}]'; if [ "$RELEASE_PROBE_BROKEN_READ" = 1 ]; then echo 403; else echo 200; fi ;;
  *'--write-out'*) echo '[{}]'; echo 200 ;;
esac
`,
    { mode: 0o700 },
  );
  assert.equal(run("stage-prebuilt").status, 1, "Unlabelled images must never become staged releases");
  assert.throws(
    () => readFileSync(join(state, "stage.ok")),
    "Failed re-staging must invalidate the old approval marker",
  );
  const labelledPodman = readFileSync(join(tools, "podman"), "utf8");
  writeFileSync(
    join(tools, "podman"),
    labelledPodman.replace(
      'case "$*" in',
      "case \"$*\" in\n  *'image inspect'*) echo deadbeef00000000000000000000000000000000 ;;",
    ),
    { mode: 0o700 },
  );
  const prebuiltStage = (prebuiltOutput: boolean, oldGuard = false) =>
    spawnSync("bash", [script, config, "stage-prebuilt", "release-deadbeef", "release-b477ac14"], {
      env: {
        ...env,
        SLK_DEPLOYMENT_TARGET: "staging",
        RELEASE_PROBE_ALLOW_MAINTENANCE: "1",
        RELEASE_PROBE_FAIL_VERIFY: oldGuard ? "0" : "1",
        RELEASE_PROBE_OLD_GUARD: oldGuard ? "1" : "0",
        ...(prebuiltOutput ? { SLK_RELEASE_PREBUILT_OUTPUT: "1" } : {}),
      },
      encoding: "utf8",
    });
  writeFileSync(calls, "");
  const incompatibleGuard = prebuiltStage(true, true);
  assert.equal(incompatibleGuard.status, 38, incompatibleGuard.stderr);
  assert.match(
    readFileSync(calls, "utf8"),
    /release-deadbeef:production compose run .*startupChecks\.ts[\s\S]*migrateLocalteamMemberships\.ts --preflight[\s\S]*release-b477ac14:production compose run .*--eval/,
  );
  assert.doesNotMatch(readFileSync(calls, "utf8"), /stop|up -d|import-all/);
  assert.throws(() => readFileSync(join(state, "stage.ok")));
  writeFileSync(calls, "");
  const mismatchedOutput = prebuiltStage(true);
  assert.equal(mismatchedOutput.status, 1, mismatchedOutput.stderr);
  assert.match(mismatchedOutput.stderr, /Prebuilt frontend output does not match/);
  assert.doesNotMatch(
    readFileSync(calls, "utf8"),
    /frontend-build/,
    "Transferred output never falls back to a host build",
  );
  writeFileSync(calls, "");
  assert.notEqual(prebuiltStage(false).status, 0);
  assert.match(
    readFileSync(calls, "utf8"),
    /frontend-build/,
    "Image-only prebuilt staging still builds missing output",
  );
  writeFileSync(join(tools, "podman"), labelledPodman, { mode: 0o700 });
  writeFileSync(join(state, "stage.ok"), "");
  const failed = run("activate");
  assert.equal(failed.status, 34, failed.stderr);
  const recorded = readFileSync(calls, "utf8");
  assert.match(recorded, /release-b477ac14:production compose up -d --no-build --no-deps directus/);
  assert.doesNotMatch(recorded, /stop maintenance/);
  assert.match(failed.stderr, /maintenance retained/);
  writeFileSync(join(state, "import.started"), "");
  const restored = run("rollback", true);
  assert.equal(restored.status, 0, restored.stderr);
  assert.equal(readFileSync(join(state, "rollback.ok"), "utf8"), "");
  assert.throws(() => readFileSync(join(state, "import.started")));
  const rollbackCalls = readFileSync(calls, "utf8");
  assert.match(rollbackCalls, /production compose run .*rollbackHomepage.ts/);
  assert.match(rollbackCalls, /release-b477ac14:production compose up -d --no-build --no-deps frontend/);
  assert.match(rollbackCalls, /production compose --profile maintenance stop maintenance/);
  const incompatible = run("rollback", true, false, true);
  assert.notEqual(incompatible.status, 0);
  assert.match(incompatible.stderr, /org-members.*HTTP 403/);
  assert.throws(() => readFileSync(join(state, "rollback.ok")));
  const refused = readFileSync(calls, "utf8").slice(rollbackCalls.length);
  assert.match(refused, /stop frontend/);
  assert.doesNotMatch(refused, /stop maintenance/);
  const auditFailure = run("activate", true, true);
  assert.equal(auditFailure.status, 36, auditFailure.stderr);
  assert.equal(
    (auditFailure.stdout.match(/Restoring previous application images/g) ?? []).length,
    1,
    "Only the coordinating shell may start rollback",
  );
  const activated = run("activate", true);
  assert.equal(activated.status, 0, activated.stderr);
  assert.equal(readFileSync(join(state, "activate.ok"), "utf8"), "");
  const releaseCalls = readFileSync(calls, "utf8");
  const activation = releaseCalls.slice(
    releaseCalls.lastIndexOf("production compose exec -T directus /directus/cli/import-all.sh"),
  );
  assert.match(
    activation,
    /import-all\.sh[\s\S]*exec -T directus .*startupChecks\.ts[\s\S]*production translation-worker/,
  );
  assert.ok(
    activation.indexOf("production translation-worker") <
      activation.indexOf("production compose up -d --no-build --no-deps frontend"),
  );
  assert.match(rollbackCalls, /release-b477ac14:production translation-worker/);
  rmSync(join(state, "backup.verified"));
  writeFileSync(config, readFileSync(config, "utf8") + "SLK_DEPLOYMENT_TARGET=staging\n");
  const staging = run("activate", true);
  assert.equal(staging.status, 0, staging.stderr);
  assert.match(readFileSync(calls, "utf8").slice(releaseCalls.length), /import-all\.sh/);

  writeFileSync(join(state, "recovery.from"), "release-12345678");
  assert.notEqual(run("activate", true).status, 0, "refuse recovery when an existing frontend is present");
  writeFileSync(
    join(tools, "podman"),
    `#!/bin/sh
case "$*" in
  *'inspect slk-test_maintenance_1'*) echo 'true localhost/slk-podman-maintenance:release-12345678' ;;
  *'volume exists'*) exit 0 ;;
esac
`,
    { mode: 0o700 },
  );
  writeFileSync(
    join(tools, "curl"),
    readFileSync(join(tools, "curl"), "utf8").replace(/echo .+homepage.+;;/, "exit 93 ;;"),
    { mode: 0o700 },
  );
  const recovery = run("activate", true);
  assert.equal(recovery.status, 0, recovery.stderr);
  writeFileSync(config, readFileSync(config, "utf8").replace("TARGET=staging", "TARGET=production"));
  writeFileSync(join(state, "backup.verified"), "fixture backup");
  assert.notEqual(run("activate", true).status, 0, "production never accepts recovery snapshots");
});
