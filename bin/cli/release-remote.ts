import { posix } from "node:path";
import { run, CommandError } from "./process.ts";
import type { ReleaseTarget } from "./release-update.ts";

export const releaseRemoteOptions = {
  remote: { type: "string", requiresArg: true, description: "SSH host alias configured for deploy or root" },
  "remote-dir": {
    type: "string",
    requiresArg: true,
    description: "Absolute checkout path on the SSH host (default: deploy's ~/stadt-land-klima)",
  },
} as const;

export type RemoteOptions = {
  recoverFrom?: string | undefined;
  host?: string | undefined;
  directory?: string | undefined;
  config?: string | undefined;
};
export const DEFAULT_STAGING_ALIAS = "staging";
const revisionPattern = /^[a-f0-9]{40}$/;

// OpenSSH passes a command string to the deployment user's shell.
const shellArgument = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

const gatewayDigest = `if [ -r /etc/caddy/application.caddy ]; then
  digest=$(sha256sum /etc/caddy/application.caddy)
  export SLK_CADDY_INSTALLED_SHA256=\${digest%% *}
fi`;
const useDeployAccount = `${gatewayDigest}
case "$(id -un)" in
  deploy) exec "$@" ;;
  root) exec runuser -u deploy -- env -u XDG_RUNTIME_DIR -u DBUS_SESSION_BUS_ADDRESS "$@" ;;
  *) printf '%s\\n' 'The SSH alias must log in as deploy or root.' >&2; exit 1 ;;
esac`;

const updateCheckout = `cd "\${1:-$HOME/stadt-land-klima}" || exit
shift
exec env PATH="/usr/local/lib/slk:$PATH" ./bin/slk release update --env production "$@"`;

// Staging provides Node only in the deploy login environment, so always enter it through a login shell.
const useStagingDeployLogin = `script=$1
if [ "$3" = update ]; then
  ${gatewayDigest}
  case "$SLK_CADDY_INSTALLED_SHA256" in
    *[!0-9a-f]*|"") ;;
    *) script="export SLK_CADDY_INSTALLED_SHA256=$SLK_CADDY_INSTALLED_SHA256
$script" ;;
  esac
fi
shift
case "$(id -un)" in
  deploy) exec /bin/sh -lc "$script" "$@" ;;
  root) exec su - deploy -c "$script" "$@" ;;
  *) printf '%s\\n' 'The SSH alias must log in as deploy or root.' >&2; exit 1 ;;
esac`;

// Positional values only: su passes them to the login shell after its own option parsing.
const stagingCheckout = `action=$1 directory=$2 config=$3 revision=$4
cd "\${directory:-$HOME/stadt-land-klima}" || exit 1
config=\${config:-$HOME/.config/slk/staging.env}
case "$action" in
  update)
    if [ -n "$5" ]; then
      exec ./bin/slk release update "$config" --env production --target staging --prebuilt "$revision" --recover-from "$5"
    fi
    if [ -n "$revision" ]; then
      exec ./bin/slk release update "$config" --env production --target staging --prebuilt "$revision"
    fi
    exec ./bin/slk release update "$config" --env production --target staging ;;
  import-images|import-output) exec ./bin/slk prebuilt "$action" "$config" "$revision" --env production ;;
  *) exit 2 ;;
esac`;

export type StagingAction = "update" | "import-images" | "import-output";

/** OpenSSH arguments for a non-interactive command; stdin is forwarded only for explicit transfers. */
export function sshArguments(host: string, args: string[], forwardStdin = false) {
  return [
    forwardStdin ? "-T" : "-nT",
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=10",
    "-o",
    "ForwardAgent=no",
    "--",
    host,
    args.map(shellArgument).join(" "),
  ];
}

export const unreachable = (host: string) =>
  new Error(`ssh could not reach "${host}" (exit 255). Configure that SSH alias or pass --remote <alias>.`);

export function sshFailure(host: string, error: unknown) {
  return error instanceof CommandError && error.code === 255 ? unreachable(host) : error;
}

async function runRemoteCommand(host: string, args: string[]) {
  try {
    await run("ssh", sshArguments(host, args));
  } catch (error) {
    throw sshFailure(host, error);
  }
}

/** Reject anything that could become an SSH option or a relative remote path before contacting the host. */
export function checkRemoteOptions({ host, directory, config }: RemoteOptions) {
  if (typeof host !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(host)) {
    throw new Error("Provide an SSH host alias with --remote, without a username or SSH options");
  }
  if (directory !== undefined && (typeof directory !== "string" || !posix.isAbsolute(directory))) {
    throw new Error("Provide the absolute checkout path on the SSH host with --remote-dir");
  }
  if (config !== undefined && (typeof config !== "string" || !posix.isAbsolute(config))) {
    throw new Error("Provide an absolute path for the private config on the SSH host");
  }
  return host;
}

/** The remote command that runs a staging action as deploy in its login environment. */
export function stagingCommand(action: StagingAction, remote: RemoteOptions, revision?: string) {
  if (revision !== undefined && !revisionPattern.test(revision))
    throw new Error("A full 40-character revision is required");
  if (action !== "update" && revision === undefined) throw new Error("Prebuilt transfers need their revision");
  return [
    "/bin/sh",
    "-c",
    useStagingDeployLogin,
    "slk-staging-ssh",
    stagingCheckout,
    "slk-staging",
    action,
    remote.directory ?? "",
    remote.config ?? "",
    revision ?? "",
    action === "update" ? (remote.recoverFrom ?? "") : "",
  ];
}

export async function runStagingUpdate(remote: RemoteOptions = {}, prebuilt?: string) {
  const host = checkRemoteOptions({ ...remote, host: remote.host ?? DEFAULT_STAGING_ALIAS });
  await runRemoteCommand(host, stagingCommand("update", remote, prebuilt));
}

export async function runReleaseUpdate(
  config?: string,
  host?: string,
  directory?: string,
  target: ReleaseTarget = "production",
  prebuilt?: string,
  recoverFrom?: string,
) {
  if (host === undefined && directory === undefined) {
    const { releaseUpdate } = await import("./release-update.ts");
    await releaseUpdate(config, target, prebuilt, recoverFrom);
    return;
  }
  if (prebuilt !== undefined) throw new Error("Use slk deploy staging --local-build for remote prebuilt releases");
  checkRemoteOptions({ host, directory, config });

  // Resolve the checkout and enter it only after switching to the deployment account.
  await runRemoteCommand(host!, [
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
