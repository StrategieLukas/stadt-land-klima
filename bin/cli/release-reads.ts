import { setTimeout as pause } from "node:timers/promises";
import type { UpdateCommand } from "./release-update.ts";
import { CommandError, run } from "./process.ts";

const routes = [
  "/api/public/site-layout",
  "/api/public/catalogs",
  "/api/public/wahlcheck",
  "/api/public/organisation-teams",
  "/api/org-members",
];

class EmptyReleaseRead extends Error {}

export function checkReleaseRead(path: string, text: string): void {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error("Public release read returned non-JSON content");
  }
  if (path === "/api/public/site-layout") {
    if (!body || typeof body !== "object" || !("pages" in body)) throw new Error("Public site layout missing pages");
    body = body.pages;
  }
  if (!Array.isArray(body) || body.some((row) => !row || typeof row !== "object" || Array.isArray(row))) {
    throw new Error("Malformed public release list");
  }
  if (
    !body.length &&
    ["/api/public/site-layout", "/api/public/catalogs", "/api/public/organisation-teams"].includes(path)
  ) {
    throw new EmptyReleaseRead("Public release read missing entries (empty list)");
  }
}

/** Retry only bounded GETs. Never include a response, origin or curl stderr in release logs. */
export async function verifyPublicReads(
  publicOrigin: string | null,
  port: string,
  execute: UpdateCommand,
  wait: (ms: number) => Promise<void> = pause,
) {
  for (const [label, origin] of [
    ["local", `http://127.0.0.1:${port}`],
    ["public", publicOrigin],
  ] as const) {
    if (!origin) continue;
    for (const path of routes) {
      for (let attempt = 1; attempt <= 3; attempt++) {
        let response: string;
        const context = `${label} ${path} (attempt ${attempt})`;
        try {
          response = await execute(
            "curl",
            [
              "--silent",
              "--write-out",
              "\n%{http_code}",
              "--connect-timeout",
              "3",
              "--max-time",
              "10",
              "--retry",
              "0",
              `${origin}${path}`,
            ],
            { capture: true },
          );
        } catch (error) {
          const code = error instanceof CommandError ? error.code : undefined;
          if (attempt === 3 || !code || ![7, 28, 52, 56].includes(code))
            throw new Error(`${context} read failed (curl ${code ?? "unavailable"})`);
          console.warn(`${context} retrying after curl ${code}`);
          await wait(attempt * 1000);
          continue;
        }
        const status = /\n(\d{3})$/.exec(response)?.[1];
        if (status !== "200") {
          if (attempt === 3 || !status || !["408", "429", "500", "502", "503", "504"].includes(status))
            throw new Error(`${context} read failed (HTTP ${status ?? "unknown"})`);
          console.warn(`${context} retrying after HTTP ${status}`);
          await wait(attempt * 1000);
          continue;
        }
        try {
          checkReleaseRead(path, response.slice(0, -4));
          break;
        } catch (error) {
          const reason = error instanceof Error ? error.message : "invalid response";
          if (!(error instanceof EmptyReleaseRead) || attempt === 3) throw new Error(`${context} ${reason}`);
          console.warn(`${context} retrying empty list`);
          await wait(attempt * 1000);
        }
      }
    }
  }
}

if (import.meta.main) {
  const port = process.argv[2];
  if (!port || !/^\d{4,5}$/.test(port) || Number(port) < 1024 || Number(port) > 65535)
    throw new Error("Invalid rollback port");
  await verifyPublicReads(null, port, run);
}
