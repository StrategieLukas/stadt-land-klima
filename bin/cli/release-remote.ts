import { posix } from "node:path";
import { run } from "./process.ts";
import type { ReleaseTarget } from "./release-update.ts";

export const releaseRemoteOptions = {
  remote: { type: "string", requiresArg: true, description: "SSH host alias configured for deploy or root" },
  "remote-dir": {
    type: "string",
    requiresArg: true,
    description: "Absolute checkout path on the SSH host (default: deploy's ~/stadt-land-klima)",
  },
} as const;

// OpenSSH passes a command string to the deployment user's shell.
const shellArgument = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

const useDeployAccount = `case "$(id -un)" in
  deploy) exec "$@" ;;
  root) exec runuser -u deploy -- env -u XDG_RUNTIME_DIR -u DBUS_SESSION_BUS_ADDRESS "$@" ;;
  *) printf '%s\\n' 'The SSH alias must log in as deploy or root.' >&2; exit 1 ;;
esac`;

const updateCheckout = `cd "\${1:-$HOME/stadt-land-klima}" || exit
shift
exec env PATH="/usr/local/lib/slk:$PATH" ./bin/slk release update --env production "$@"`;

const updateStagingCheckout = `cd "$HOME/stadt-land-klima" || exit 1
exec ./bin/slk release update "$HOME/.config/slk/staging.env" --env production --target staging`;

async function runRemoteCommand(host: string, args: string[]) {
  await run("ssh", [
    "-nT",
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=10",
    "-o",
    "ForwardAgent=no",
    "--",
    host,
    args.map(shellArgument).join(" "),
  ]);
}

export async function runStagingUpdate() {
  await runRemoteCommand("root@staging", ["su", "-", "deploy", "-c", updateStagingCheckout]);
}

export async function runReleaseUpdate(
  config?: string,
  host?: string,
  directory?: string,
  target: ReleaseTarget = "production",
) {
  if (host === undefined && directory === undefined) {
    const { releaseUpdate } = await import("./release-update.ts");
    await releaseUpdate(config, target);
    return;
  }
  if (typeof host !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(host)) {
    throw new Error("Provide an SSH host alias with --remote, without a username or SSH options");
  }
  if (directory !== undefined && (typeof directory !== "string" || !posix.isAbsolute(directory))) {
    throw new Error("Provide the absolute checkout path on the SSH host with --remote-dir");
  }
  if (config !== undefined && (typeof config !== "string" || !posix.isAbsolute(config))) {
    throw new Error("Provide an absolute path for the private config on the SSH host");
  }

  // Resolve the checkout and enter it only after switching to the deployment account.
  await runRemoteCommand(host, [
    "/bin/sh",
    "-c",
    useDeployAccount,
    "slk-release-ssh",
    "/bin/sh",
    "-c",
    updateCheckout,
    "slk-release-update",
    directory ?? "",
    ...(config === undefined ? [] : [config]),
    ...(target === "staging" ? ["--target", target] : []),
  ]);
}
