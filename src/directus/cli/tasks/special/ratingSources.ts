import { createHash } from "node:crypto";
import { lookup } from "node:dns";
import { get as httpGet, type RequestOptions, type IncomingMessage } from "node:http";
import { get as httpsGet } from "node:https";
import { isIP } from "node:net";
import { setTimeout as pause } from "node:timers/promises";
import ipaddr from "ipaddr.js";
import { find } from "linkifyjs";

export type RatingSource = { rating: string; team: string; catalog: string; measure: string; source: string };
type Reference = Omit<RatingSource, "source">;
type Probe = { status: number; location?: string; digest?: string };
type Outcome = { state: "dead" | "ok" | "blocked" | "review" | "unreachable"; status?: number; digest?: string };

export function sourceInventory(rows: RatingSource[]) {
  const links = new Map<string, Reference[]>();
  for (const { source, ...reference } of rows) {
    const seen = new Set<string>();
    for (const match of find(source, "url", { defaultProtocol: "https" })) {
      if (match.href.length > 2048) continue;
      const url = URL.parse(match.href);
      if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) continue;
      url.hash = "";
      if (seen.has(url.href)) continue;
      seen.add(url.href);
      const refs = links.get(url.href) ?? [];
      refs.push(reference);
      links.set(url.href, refs);
    }
  }
  return links;
}

export function publicAddress(address: string) {
  if (address === "168.63.129.16" || !isIP(address)) return false;
  const ip = ipaddr.parse(address);
  return ip.range() === "unicast" && (ip.kind() === "ipv4" || (ip.toByteArray()[0]! & 0xe0) === 0x20);
}

const blocked = new Error("Restricted destination");
function allowed(url: URL) {
  const host = url.hostname.replace(/\.$/, "");
  return (
    ["http:", "https:"].includes(url.protocol) &&
    !url.port &&
    !url.username &&
    !url.password &&
    url.href.length <= 2048 &&
    !isIP(host) &&
    !host.startsWith("[") &&
    host.includes(".") &&
    !/(?:^|\.)(?:localhost|local|internal|invalid|test|onion)$/i.test(host)
  );
}

// Resolve inside the socket lookup so the connection uses precisely the checked
// address. A redirect gets its own fresh lookup. No CMS headers or cookies.
async function probe(url: URL, signal: AbortSignal): Promise<Probe> {
  const response = await new Promise<IncomingMessage>((resolve, reject) => {
    const get = url.protocol === "https:" ? httpsGet : httpGet;
    const options: RequestOptions & { autoSelectFamily: boolean } = {
      agent: false,
      signal,
      autoSelectFamily: false,
      headers: { "User-Agent": "Stadt-Land-Klima/1.0 (rating source check)", "Accept-Encoding": "identity" },
      lookup(host, _options, callback) {
        lookup(host, { all: true }, (error, addresses) => {
          if (error) return callback(error, "", 0);
          const first = addresses[0];
          if (!first || !addresses.every((row) => publicAddress(row.address))) return callback(blocked, "", 0);
          callback(null, first.address, first.family);
        });
      },
    };
    get(url, options, resolve).on("error", reject);
  });
  const status = response.statusCode ?? 0;
  try {
    if (status !== 200) return { status, location: response.headers.location };
    const hash = createHash("sha256");
    let length = 0;
    for await (const chunk of response) {
      length += chunk.length;
      if (length > 2_000_000) return { status };
      hash.update(chunk);
    }
    if (!response.complete) throw new Error("Incomplete response");
    return { status, digest: hash.digest("hex") };
  } finally {
    response.destroy();
  }
}

export async function inspectSource(href: string, request = probe): Promise<Outcome> {
  const signal = AbortSignal.timeout(10_000);
  let url = URL.parse(href);
  try {
    for (let i = 0; i <= 3; i++) {
      if (!url || !allowed(url)) return { state: "blocked" };
      const { status, location, digest } = await request(url, signal);
      if ([301, 302, 303, 307, 308].includes(status) && location) {
        const next = URL.parse(location, url);
        if (!next || (url.protocol === "https:" && next.protocol !== "https:")) return { state: "blocked" };
        url = next;
        continue;
      }
      if (status === 404 || status === 410) return { state: "dead", status };
      if (status >= 200 && status < 300) return { state: "ok", status, digest };
      return { state: "review", status };
    }
    return { state: "review" };
  } catch (error) {
    return { state: error === blocked ? "blocked" : "unreachable" };
  }
}

export async function checkSources(
  rows: RatingSource[],
  active: boolean,
  previous: Map<string, string>,
  request = inspectSource,
) {
  const inventory = [...sourceInventory(rows)];
  if (inventory.length > 10000) throw new Error("Source limit exceeded");
  const results = [];
  for (const [url, references] of inventory) {
    if (!active) {
      results.push({ url, references, state: "unchecked" });
      continue;
    }
    if (results.length) await pause(250);
    const result = await request(url);
    const before = previous.get(url);
    results.push({
      url,
      references,
      ...result,
      lastDigest: result.digest ?? before,
      changed: before && result.digest ? before !== result.digest : null,
    });
  }
  return results;
}
