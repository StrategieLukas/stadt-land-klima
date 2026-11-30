import { posix } from "node:path";
import { run } from "./process.ts";

export const releaseRemoteOptions = {
  remote: { type: "string", requiresArg: true, description: "SSH host alias for the deploy user" },
  "remote-dir": { type: "string", requiresArg: true, description: "Absolute checkout path on the SSH host" },
} as const;

// OpenSSH passes a command string to the deployment user's shell.
const shellArgument = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

export async function runReleaseUpdate(config?: string, host?: string, directory?: string) {
  if (host === undefined && directory === undefined) {
    const { releaseUpdate } = await import("./release-update.ts");
    await releaseUpdate(config);
    return;
  }
  if (typeof host !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(host)) {
    throw new Error("Provide an SSH host alias with --remote, without a username or SSH options");
  }
  if (typeof directory !== "string" || !posix.isAbsolute(directory)) {
    throw new Error("Provide the absolute checkout path on the SSH host with --remote-dir");
  }
  if (config !== undefined && (typeof config !== "string" || !posix.isAbsolute(config))) {
    throw new Error("Provide an absolute path for the private config on the SSH host");
  }

  const command =
    `cd ${shellArgument(directory)} && exec env PATH="/usr/local/lib/slk:$PATH" ./bin/slk release update --env production` +
    (config === undefined ? "" : ` ${shellArgument(config)}`);
  await run("ssh", [
    "-nT",
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=10",
    "-o",
    "ForwardAgent=no",
    "-l",
    "deploy",
    "--",
    host,
    command,
  ]);
}
