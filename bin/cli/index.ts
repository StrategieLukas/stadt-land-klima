import yargs from "yargs";
import { checkCommand } from "./check-command.ts";
import { CHECK_PROFILES } from "./check-plan.ts";
import { hideBin } from "yargs/helpers";
import { hostEnvironment } from "./host-environment.ts";
import { createBundle, verifyBundle } from "../lib/portable-backup.ts";
import { node, run, root, CommandError, type Environment } from "./process.ts";
import { cliVersion, printHelp } from "./presentation.ts";
import { releaseRemoteOptions, runReleaseUpdate, runStagingUpdate } from "./release-remote.ts";
import { gatewayTargets } from "./gateway.ts";

process.umask(0o077);
const passthrough = (args: unknown): string[] => (Array.isArray(args) ? args.map(String) : []);
const recoveryOption = {
  type: "string",
  requiresArg: true,
  description: "Recover a failed prebuilt staging activation from its release-<sha> checkpoint",
} as const;
const podmanOverride = {
  type: "boolean",
  default: false,
  description: "Development only: skip the Podman version check; retain all other checks",
} as const;
function checkPodmanOverride(argv: { "unsafe-skip-podman-version-check": boolean; env: string }) {
  return (
    !argv["unsafe-skip-podman-version-check"] ||
    argv.env === "development" ||
    "--unsafe-skip-podman-version-check is only allowed with --env development"
  );
}

let failureHelpShown = false;
const parser = yargs(hideBin(process.argv))
  .scriptName("slk")
  .usage("$0 <group> <action> [options] [-- tool arguments]")
  .option("env", {
    alias: "e",
    choices: ["development", "production"] as const,
    default: "development" as Environment,
    description: "Target deployment",
    requiresArg: true,
  })
  .parserConfiguration({ "populate--": true, "boolean-negation": false })
  .strict()
  .demandCommand(1)
  .version("version", "Show repository version", cliVersion())
  .help()
  .wrap(Math.min(110, process.stdout.columns || 110))
  .command(
    "mail-sync <action>",
    "Reconcile Authentik department and project addresses with Stalwart mailing lists",
    (p) => p.positional("action", { choices: ["plan", "apply"] as const }),
    async (argv) => {
      const { syncGroupMail } = await import("./mail-sync.ts");
      for (const { group, change } of await syncGroupMail(argv.action!)) console.log(`${group}: ${change}`);
    },
  )
  .command(
    "monitoring <action>",
    "Plan, install or verify Vector ingestion, VictoriaLogs and existing monitoring Quadlets",
    (p) =>
      p.positional("action", { choices: ["plan", "install", "verify"] as const }).option("config", {
        type: "string",
        demandOption: true,
        description: "Absolute owner-only monitoring JSON file",
      }),
    async (argv) => {
      const { monitoringInstall } = await import("./monitoring-install.ts");
      await monitoringInstall(argv.action!, argv.config);
    },
  )
  .command(
    "gateway prepare <directory>",
    "Build a Caddy gateway and GeoIP snapshot from the current Git branch",
    (p) =>
      p
        .positional("directory", { type: "string", description: "New directory for the host gateway candidate" })
        .option("target", { choices: gatewayTargets, demandOption: true, description: "Gateway host environment" })
        .option("month", {
          type: "string",
          requiresArg: true,
          description: "DB-IP Country Lite release month (YYYY-MM)",
        })
        .option("include", {
          type: "string",
          array: true,
          default: [],
          description: "Preserve a site import in /etc/caddy",
        }),
    async (argv) => {
      const { prepareGateway } = await import("./gateway.ts");
      await prepareGateway(argv.target, argv.directory!, argv.month, argv.include);
    },
  )
  .command(
    "host <action>",
    "Plan, install or verify reviewed production host service copies (root/Linux)",
    (p) =>
      p
        .positional("action", { choices: ["plan", "install", "verify"] as const })
        .option("config", { type: "string", demandOption: true, description: "Absolute root-only host dotenv file" })
        .option("node-binary", {
          type: "string",
          description: "Verified Node binary to install; defaults to installed runtime",
        }),
    async (argv) => {
      const args = [
        "bin/cli/host-maintenance.ts",
        argv.action!,
        argv.config,
        argv.nodeBinary ?? "/usr/local/lib/slk/node",
      ];
      if (argv.action === "install")
        await run("flock", [
          "--nonblock",
          "--conflict-exit-code",
          "75",
          "/run/lock/staedtechallenge-backup.lock",
          process.execPath,
          ...args,
        ]);
      else await node(args[0]!, args.slice(1));
    },
  )
  .command(
    "stack <action> [services..]",
    "Build, run and inspect the rootless Podman stack",
    (p) =>
      p
        .positional("action", {
          choices: [
            "doctor",
            "build",
            "start",
            "prepare",
            "restart",
            "stop",
            "audit",
            "compose",
            "maintenance",
            "translation-worker",
          ] as const,
        })
        .positional("services", { type: "string", array: true, default: [] })
        .option("import", { type: "boolean", default: false, description: "Import YAML after CMS readiness" })
        .option("prepare-only", { type: "boolean", default: false })
        .option("no-directus-build", { type: "boolean", default: false })
        .option("no-frontend-build", { type: "boolean", default: false })
        .option("unsafe-skip-podman-version-check", podmanOverride)
        .check(checkPodmanOverride),
    async (argv) => {
      const { performStack } = await import("./stack.ts");
      const args = [...(argv.services ?? []), ...passthrough(argv["--"])];
      await performStack(argv.env, argv.action!, args, {
        import: argv.import,
        prepareOnly: argv.prepareOnly,
        noDirectusBuild: argv.noDirectusBuild,
        noFrontendBuild: argv.noFrontendBuild,
        unsafeSkipPodmanVersionCheck: argv.unsafeSkipPodmanVersionCheck,
      });
    },
  )
  .command(
    "cache <action>",
    "Flush CMS/frontend application caches and restart those services",
    (p) =>
      p
        .positional("action", { choices: ["flush"] as const })
        .option("dry-run", { type: "boolean", default: false, description: "Show the plan without changing services" })
        .option("unsafe-skip-podman-version-check", podmanOverride)
        .check(checkPodmanOverride)
        .check((argv) => !passthrough(argv["--"]).length || "Cache flush does not accept forwarded arguments"),
    async (argv) => {
      if (argv.dryRun) {
        const { cacheFlushPlan } = await import("./cache.ts");
        console.log("Dry run; no services or cache files will change.");
        for (const line of cacheFlushPlan(argv.env)) console.log(line);
        return;
      }
      const { performStack } = await import("./stack.ts");
      await performStack(argv.env, "cache-flush", [], {
        unsafeSkipPodmanVersionCheck: argv.unsafeSkipPodmanVersionCheck,
      });
    },
  )
  .command(
    "database <action>",
    "Backups, SQL, sanitization, role hardening and verified core upgrades",
    (p) =>
      p
        .positional("action", { choices: ["export", "import", "sql", "sanitize", "check", "upgrade", "role"] as const })
        .option("apply", { type: "boolean", default: false, description: "Apply a core upgrade after verification" })
        .option("logical", { type: "boolean", default: false, description: "Restore into new named volumes" })
        .check((argv) => {
          if (argv.action !== "role") return true;
          const [action, plan, role] = passthrough(argv["--"]);
          return (
            Boolean(plan && ((action === "plan" && role) || action === "apply")) ||
            "Use database role -- plan /absolute/private/plan.json new_role, or -- apply /absolute/private/plan.json"
          );
        }),
    async (argv) => {
      const { runtime } = await import("./stack.ts");
      const { databaseTransfer, sanitize, databaseRole } = await import("./operations.ts");
      const { checkCoreData, upgradeCore } = await import("./core.ts");
      const rt = await runtime(argv.env),
        args = passthrough(argv["--"]);
      switch (argv.action) {
        case "export":
        case "import":
        case "sql":
          await databaseTransfer(rt, argv.action, args);
          break;
        case "sanitize":
          await sanitize(rt);
          break;
        case "check":
          await checkCoreData(rt);
          break;
        case "upgrade":
          await upgradeCore(rt, argv.apply, argv.logical);
          break;
        case "role":
          await databaseRole(rt, args);
          break;
      }
    },
  )
  .command(
    "cms <action>",
    "Import/export YAML, open a shell or apply registered migrations",
    (p) =>
      p
        .positional("action", { choices: ["import", "export", "shell", "migrate", "cli"] as const })
        .option("unsafe-skip-podman-version-check", podmanOverride)
        .check(checkPodmanOverride),
    async (argv) => {
      const { runtime } = await import("./stack.ts");
      const { migrate } = await import("./operations.ts");
      const rt = await runtime(argv.env, "runtime", argv.unsafeSkipPodmanVersionCheck),
        args = passthrough(argv["--"]);
      if (argv.action === "migrate") await migrate(rt);
      else
        await rt.compose([
          "exec",
          ...(argv.action === "shell" ? [] : ["-T"]),
          "directus",
          ...(argv.action === "shell"
            ? ["bash"]
            : argv.action === "cli"
              ? ["node", "/directus/cli/index.mjs"]
              : [`/directus/cli/${argv.action}-all.sh`]),
          ...args,
        ]);
    },
  )
  .command(
    "frontend <action>",
    "Open the frontend runtime shell",
    (p) => p.positional("action", { choices: ["shell"] as const }),
    async (argv) => {
      const { runtime } = await import("./stack.ts");
      await (await runtime(argv.env)).compose(["exec", "frontend", "bash", ...passthrough(argv["--"])]);
    },
  )
  .command(
    "extensions <action>",
    "Check or compile every maintained CMS extension",
    (p) =>
      p
        .positional("action", { choices: ["check", "build"] as const })
        .option("jobs", { type: "number", description: "Maximum concurrent extension packages (1–16)" })
        .requiresArg("jobs"),
    async (argv) => {
      await checkCommand({
        profile: "quality",
        environment: argv.env,
        only: ["extensions"],
        list: false,
        output: "brief",
        tail: 12,
        ...(argv.action === "check" ? { extensionScript: "typecheck" } : {}),
        ...(argv.jobs === undefined ? {} : { jobs: argv.jobs }),
      });
    },
  )
  .command(
    "check [profile]",
    "Run shared CI/local gates with concise results and private full logs",
    (p) =>
      p
        .positional("profile", { choices: CHECK_PROFILES, default: "ready" as const })
        .option("only", {
          type: "string",
          array: true,
          default: [],
          description: "Check IDs/groups (comma-separated or repeated); includes prerequisites",
        })
        .option("output", { choices: ["brief", "summary", "json", "full"] as const, default: "summary" as const })
        .option("list", { type: "boolean", default: false, description: "List the plan without executing checks" })
        .option("tail", {
          type: "number",
          default: 30,
          description: "Failure excerpt lines (1–200); full logs are always retained",
        })
        .option("timeout-seconds", { type: "number", description: "Override each check's timeout (1–7200 seconds)" })
        .option("target", {
          choices: ["staging", "production"] as const,
          description: "Explicit deployed origin for the read-only release profile",
        })
        .option("jobs", { type: "number", description: "Maximum concurrent checks (1–16)" })
        .option("resume", { type: "string", description: "Reuse passes from a matching full local readiness report" })
        .requiresArg(["only", "output", "tail", "timeout-seconds", "target", "jobs", "resume"])
        .check(
          (argv) =>
            argv.profile !== "release" ||
            Boolean(argv.target) ||
            "The read-only release profile requires --target staging or --target production.",
        ),
    async (argv) => {
      await checkCommand({
        profile: argv.profile,
        environment: argv.env,
        only: argv.only,
        output: argv.output,
        list: argv.list,
        tail: argv.tail,
        ...(argv.jobs === undefined ? {} : { jobs: argv.jobs }),
        ...(argv.resume ? { resume: argv.resume } : {}),
        ...(argv.timeoutSeconds === undefined ? {} : { timeoutSeconds: argv.timeoutSeconds }),
        ...(argv.target ? { target: argv.target } : {}),
      });
    },
  )
  .command(
    "test <target>",
    "Run regression, runtime, dependency or deployment checks",
    (p) =>
      p.positional("target", {
        choices: [
          "dev",
          "full",
          "staging",
          "unit",
          "podman",
          "caddy",
          "dependencies",
          "images",
          "logical",
          "runtime",
        ] as const,
      }),
    async (argv) => {
      const { tests } = await import("./operations.ts");
      await tests(argv.target!, passthrough(argv["--"]));
    },
  )
  .command(
    "backup <action> [directory]",
    "Create or verify recovery bundles and apply local or cloud backup retention",
    (p) =>
      p
        .positional("action", { choices: ["create", "verify", "retain", "retain-cloud"] as const })
        .positional("directory", { type: "string" })
        .option("project", { type: "string" })
        .option("output", { type: "string" })
        .option("config", { type: "string", array: true, default: [] })
        .option("host", { type: "string", description: "Explicit Restic snapshot host for cloud retention" })
        .option("tag", { type: "string", description: "Explicit Restic app tag for cloud retention" })
        .option("apply", { type: "boolean", default: false, description: "Apply retention; default is dry-run" })
        .option("writers-stopped", { type: "boolean", default: false })
        .requiresArg(["project", "output", "config", "host", "tag"])
        .check((argv) => {
          if (argv.action === "verify") return Boolean(argv.directory) || "Provide a backup directory to verify";
          if (argv.action !== "create") return true;
          if (!(argv.project || process.env.SLK_PODMAN_PROJECT) || !argv.output)
            return "Provide --project and --output for the stopped source stack";
          return argv.writersStopped || "Stop external writers and deployment automation, then pass --writers-stopped";
        }),
    async (argv) => {
      if (argv.action === "retain-cloud") {
        const { retainCloudBackups } = await import("./cloud-retention.ts");
        retainCloudBackups(argv.host ?? "", argv.tag ?? "", argv.apply);
      } else if (argv.action === "retain") {
        if (argv.directory) throw new Error("Local retention uses only this user's release directory");
        if (argv.config.length > 1) throw new Error("Select one private host configuration for release retention");
        const [config] = argv.config;
        await node(
          "bin/cli/release-retention.ts",
          argv.apply ? ["--apply"] : [],
          config ? { env: hostEnvironment(config) } : {},
        );
      } else if (argv.action === "verify") {
        if (!argv.directory) throw new Error("Provide a backup directory to verify");
        await verifyBundle(argv.directory);
        console.log("All backup checksums verified.");
      } else {
        const project = argv.project ?? process.env.SLK_PODMAN_PROJECT;
        if (!project || !argv.output) throw new Error("Provide --project and --output for the stopped source stack");
        console.log(
          await createBundle({
            engine: "podman",
            project,
            output: argv.output,
            configs: argv.config,
            writersStopped: argv.writersStopped,
          }),
        );
      }
    },
  )
  .command(
    "translations <action>",
    "Configure translation targets, run now, clear pending work or inspect status; paid memory and budgets are preserved",
    (p) =>
      p
        .positional("action", { choices: ["status", "configure", "run", "clear"] as const })
        .option("targets", {
          type: "string",
          description: "Ordered comma-separated generation targets, e.g. en-GB or en-GB,it-IT",
        })
        .option("namespace", {
          type: "string",
          description: "Explicit semantic namespace when changing provider settings",
        }),
    async (argv) => {
      if (argv.action === "configure" && !argv.targets) throw new Error("Configure requires --targets");
      if (argv.targets && argv.action !== "configure") throw new Error("--targets is only valid for configure");
      if (argv.namespace && argv.action !== "run") throw new Error("--namespace is only valid for run");
      const { runtime } = await import("./stack.ts");
      const rt = await runtime(argv.env);
      await rt.compose([
        "exec",
        "-T",
        "-e",
        "DIRECTUS_URL=http://127.0.0.1:8055",
        "directus",
        "node",
        "/directus/cli/contentTranslations.ts",
        argv.action!,
        ...(argv.targets ? [argv.targets] : argv.namespace ? [argv.namespace] : []),
      ]);
    },
  )
  .command(
    "images <action>",
    "Inspect or apply image retention while preserving active, previous and recovery images",
    (p) =>
      p
        .positional("action", { choices: ["retain"] as const })
        .option("project", { type: "string", demandOption: true })
        .option("apply", { type: "boolean", default: false }),
    async (argv) => {
      await node("bin/cli/image-retention.ts", ["--project", argv.project, ...(argv.apply ? ["--apply"] : [])]);
    },
  )
  .command(
    "release <action> [config] [tag] [previous]",
    "Update the deployment branch automatically, or back up, stage, activate and roll back an application release",
    (p) =>
      p
        .positional("action", {
          choices: ["update", "backup", "stage", "stage-prebuilt", "activate", "rollback"] as const,
        })
        .positional("config", { type: "string" })
        .positional("tag", { type: "string" })
        .positional("previous", { type: "string" })
        .options(releaseRemoteOptions)
        .option("target", { choices: ["production", "staging"] as const, description: "Deployment for release update" })
        .option("recover-from", recoveryOption)
        .check(
          (argv) =>
            argv.recoverFrom === undefined ||
            (argv.action === "update" &&
              argv.target === "staging" &&
              !!argv.prebuilt &&
              !argv.remote &&
              typeof argv.recoverFrom === "string" &&
              /^release-[a-f0-9]{8,40}$/.test(argv.recoverFrom)) ||
            "--recover-from requires a prebuilt staging update and a failed release tag",
        )
        .option("prebuilt", {
          type: "string",
          requiresArg: true,
          description: "Staging only: origin/staging revision whose images and frontend output were imported",
        })
        .check((argv) => argv.env === "production" || "Release operations require explicit --env production")
        .check((argv) => argv.target === undefined || argv.action === "update" || "--target requires release update")
        .check((argv) => argv.target !== "staging" || Boolean(argv.config) || "Provide the private staging host config")
        .check(
          (argv) =>
            argv.prebuilt === undefined ||
            (argv.target === "staging" && /^[a-f0-9]{40}$/.test(argv.prebuilt)) ||
            "--prebuilt needs release update --target staging and a full revision",
        )
        .check((argv) =>
          argv.action === "update" || (argv.remote === undefined && argv.remoteDir === undefined)
            ? true
            : "SSH options are available for release update",
        )
        .check((argv) =>
          argv.action === "update"
            ? (!argv.tag && !argv.previous) || "Automatic updates select their own release tags"
            : Boolean(argv.config && argv.tag && argv.previous) || "Provide config, tag and previous release",
        ),
    async (argv) => {
      if (argv.env !== "production") throw new Error("Release operations require explicit --env production");
      if (argv.action === "update") {
        await runReleaseUpdate(argv.config, argv.remote, argv.remoteDir, argv.target, argv.prebuilt, argv.recoverFrom);
        return;
      }
      await run("bash", [root + "podman/release/run.sh", argv.config!, argv.action!, argv.tag!, argv.previous!], {
        env: hostEnvironment(argv.config!, false),
      });
    },
  )
  .command(
    "cms-origin <action> <config> <state> [origin]",
    "Checkpoint or restore private CMS origin settings",
    (p) =>
      p
        .positional("action", { choices: ["prepare", "restore"] as const })
        .positional("config", { type: "string" })
        .positional("state", { type: "string" })
        .positional("origin", { type: "string" })
        .check((argv) => argv.action !== "prepare" || Boolean(argv.origin) || "Provide the HTTPS CMS origin"),
    async (argv) => {
      try {
        const { prepareCmsOrigin, restoreCmsOrigin } = await import("../lib/cms-origin.ts");
        if (argv.action === "prepare") {
          if (!argv.origin) throw new Error("Provide the HTTPS CMS origin");
          console.log(JSON.stringify(prepareCmsOrigin(argv.config!, argv.state!, argv.origin)));
        } else {
          restoreCmsOrigin(argv.config!, argv.state!);
          console.log("Private origin configuration restored");
        }
      } catch {
        throw new Error("CMS origin update failed; private configuration values are withheld");
      }
    },
  )
  .command(
    "prebuilt <action> <config> <revision>",
    "Import a staging release built on a workstation (run by deploy staging --local-build)",
    (p) =>
      p
        .positional("action", { choices: ["import-images", "import-output"] as const })
        .positional("config", { type: "string", description: "Private staging host config" })
        .positional("revision", { type: "string", description: "Full origin/staging revision of the transfer" })
        .check((argv) => argv.env === "production" || "Prebuilt imports require explicit --env production"),
    async (argv) => {
      const { lockedPrebuiltImport } = await import("./release-prebuilt.ts");
      lockedPrebuiltImport(argv.action!, argv.config!, argv.revision!);
    },
  )
  .command(
    "deploy <action>",
    "Update a deployment or explicitly deploy the external staging checkout",
    (p) =>
      p
        .positional("action", { choices: ["update", "staging"] as const })
        .option("config", {
          type: "string",
          description: "Private host config (staging: path on the host, default ~/.config/slk/staging.env)",
        })
        .options(releaseRemoteOptions)
        .option("recover-from", recoveryOption)
        .check(
          (argv) =>
            argv.recoverFrom === undefined ||
            (argv.action === "staging" &&
              argv.localBuild === true &&
              typeof argv.recoverFrom === "string" &&
              /^release-[a-f0-9]{8,40}$/.test(argv.recoverFrom)) ||
            "--recover-from requires staging --local-build and a failed release tag",
        )
        .option("local-build", {
          type: "boolean",
          default: false,
          description: "Staging: build images and frontend output locally from origin/staging and stream them over SSH",
        })
        .option("no-backup", { type: "boolean", default: false })
        .option("no-restart", { type: "boolean", default: false })
        .option("no-directus-build", { type: "boolean", default: false })
        .option("no-frontend-build", { type: "boolean", default: false })
        .check((argv) =>
          argv.action === "staging" ||
          (argv.action === "update" && argv.env === "production") ||
          (argv.remote === undefined && argv.remoteDir === undefined)
            ? true
            : "SSH options for deploy update require --env production",
        )
        .check((argv) => argv.action === "staging" || !argv.localBuild || "--local-build is only available for staging")
        .check(
          (argv) =>
            argv.action !== "staging" ||
            !(argv.noBackup || argv.noRestart || argv.noDirectusBuild || argv.noFrontendBuild) ||
            "Staging uses the guarded release workflow; skip flags are unavailable",
        ),
    async (argv) => {
      if (argv.action === "update" && argv.env === "production") {
        if (argv.noBackup || argv.noRestart || argv.noDirectusBuild || argv.noFrontendBuild)
          throw new Error("Production updates use verified application releases; skip flags are unavailable");
        await runReleaseUpdate(argv.config, argv.remote, argv.remoteDir);
        return;
      }
      if (argv.action === "staging") {
        const remote = { host: argv.remote, directory: argv.remoteDir, config: argv.config };
        if (argv.localBuild) {
          const { deployPrebuiltStaging } = await import("./release-prebuilt.ts");
          await deployPrebuiltStaging({ ...remote, recoverFrom: argv.recoverFrom });
        } else await runStagingUpdate(remote);
        return;
      }
      const { update } = await import("./operations.ts");
      await update(argv.env, {
        noBackup: argv.noBackup,
        noRestart: argv.noRestart,
        noDirectusBuild: argv.noDirectusBuild,
        noFrontendBuild: argv.noFrontendBuild,
      });
    },
  )
  .example("$0 stack build --env production", "Build application/data/maintenance images")
  .example("$0 release update --env production", "Fetch main, verify backups, stage and activate an application update")
  .example("$0 release update --env production --remote prod", "Run the guarded release updater over SSH as deploy")
  .example("$0 deploy staging --remote slk-staging", "Update staging from origin/staging over an SSH alias")
  .example("$0 deploy staging --local-build", "Build staging locally from origin/staging and stream it over SSH")
  .example("$0 stack start --env production --import", "Start and import YAML")
  .example("$0 stack restart frontend --env production", "Reload edited runtime settings")
  .example("$0 cache flush", "Flush development application caches and restart CMS/frontend")
  .example("$0 stack compose --env development -- exec -T directus node --version", "Forward provider options after --")
  .example("$0 database export --env production > backup.sql", "Export through the bootstrap operator")
  .example("$0 check ready --output brief", "Run local readiness gates and show only counts and failures")
  .example("$0 check quality --only static --output json", "Run only static CI gates with a JSON report")
  .example("$0 test dev", "Run the required development regression suite")
  .showHelpOnFail(true)
  .fail((message, error, usage) => {
    if (message && !failureHelpShown) {
      failureHelpShown = true;
      usage.showHelp((text) => printHelp(text, process.stderr));
    }
    throw error instanceof Error ? error : new Error(message);
  })
  .exitProcess(false);
try {
  await parser.parseAsync(hideBin(process.argv), {}, (_error, argv, output) => {
    if (!output) return;
    if (argv.help) printHelp(output, process.stdout);
    else console.log(output);
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : "Command failed");
  process.exitCode = error instanceof CommandError ? error.code : 1;
}
