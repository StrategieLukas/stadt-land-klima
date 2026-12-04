import { closeSync, copyFileSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { capture, root, run } from "./process.ts";

export const gatewayTargets = ["staging", "production"] as const;
type GatewayTarget = (typeof gatewayTargets)[number];

const companionFiles = [
  "application.caddy",
  "directus.caddy",
  "geoip.caddy",
  "global-options.caddy",
  "global.caddy",
  "global.future.caddy",
  "legacy-cms.caddy",
] as const;

export function gatewayEntrypoint(template: string, extraImports: string[]): string {
  for (const file of extraImports) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*\.caddy$/.test(file) || (companionFiles as readonly string[]).includes(file))
      throw new Error("Preserved imports must be separate Caddyfile names under /etc/caddy");
  }
  return [template.trimEnd(), ...new Set(extraImports.map((file) => `import /etc/caddy/${file}`)), ""].join("\n");
}

export async function prepareGateway(
  target: GatewayTarget,
  destination: string,
  month: string | undefined,
  extra: string[],
) {
  if (process.platform !== "linux") throw new Error("Prepare the Linux gateway on a Linux host");
  if (month !== undefined && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
    throw new Error("Specify a DB-IP release month as YYYY-MM");
  const source = join(root, "caddy");
  const config = gatewayEntrypoint(readFileSync(join(source, `Caddyfile.${target}`), "utf8"), extra);
  const revision = await capture("git", ["rev-parse", "HEAD"]);
  const branch = await capture("git", ["symbolic-ref", "--short", "HEAD"]);
  if (await capture("git", ["status", "--porcelain", "--untracked-files=all", "--", "caddy"]))
    throw new Error("Commit the gateway sources to the selected Git branch before preparing host artifacts");

  const output = resolve(destination);
  mkdirSync(output, { mode: 0o700 });
  const imageIdFile = join(output, "image.id");
  await run("podman", [
    "--remote=false",
    "build",
    "--iidfile",
    imageIdFile,
    "--file",
    join(source, "Containerfile"),
    source,
  ]);
  const image = readFileSync(imageIdFile, "utf8").trim();
  if (!/^(?:sha256:)?[a-f0-9]{64}$/.test(image)) throw new Error("Podman returned an invalid gateway image ID");
  for (const binary of ["caddy", "slk-geoip"]) {
    const file = openSync(join(output, binary), "wx", 0o700);
    try {
      await run(
        "podman",
        ["--remote=false", "run", "--rm", "--network=none", "--entrypoint=/bin/cat", image, `/usr/bin/${binary}`],
        {
          output: file,
        },
      );
    } finally {
      closeSync(file);
    }
  }
  const snapshot = join(output, "snapshot");
  await run(join(output, "slk-geoip"), [...(month === undefined ? [] : ["-month", month]), snapshot]);
  writeFileSync(join(output, "Caddyfile"), config, { flag: "wx" });
  for (const file of [...companionFiles, "slk-geoip.service", "caddy.geoip.conf"])
    copyFileSync(join(source, file), join(output, file));
  writeFileSync(join(output, "release.json"), `${JSON.stringify({ target, branch, revision, image }, null, 2)}\n`, {
    flag: "wx",
  });
  console.log(`Gateway candidate ${revision} for ${target} prepared at ${output}`);
}
