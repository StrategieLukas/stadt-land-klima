import { createHash } from "node:crypto";

// Per Nuxt worker. A tile may be large enough that counting entries alone
// cannot bound memory. Refresh popularity on reads to favour overview zooms.
const maxBytes = 48 * 1024 * 1024;
const maxTile = 2 * 1024 * 1024;
const maxEntries = 512;
const variants = ["accept", "accept-encoding", "accept-language", "origin"];
const binary = /^(image\/png|application\/(?:vnd\.mapbox-vector-tile|x-protobuf|protobuf))(?:;|$)/i;
type Tile = { bytes: Uint8Array<ArrayBuffer>; headers: Headers; saved: number; age: number; ttl: number };
const tiles = new Map<string, Tile>();
const pending = new Map<string, Promise<Tile | undefined>>();
let size = 0;

export function isMapTile(path: string) {
  return /^\/api\/collections\/[\w-]+\/(?:overview|maps\/[\w-]+)\/tiles\/\d{1,2}\/\d{1,10}\/\d{1,10}\.pbf$/.test(path);
}

function remove(key: string) {
  size -= tiles.get(key)?.bytes.byteLength ?? 0;
  tiles.delete(key);
}

function responseFor(tile: Tile) {
  const headers = new Headers(tile.headers);
  headers.set("age", String(tile.age + Math.floor((Date.now() - tile.saved) / 1000)));
  return new Response(tile.bytes, { headers });
}

async function collect(response: Response) {
  if (!response.body || Number(response.headers.get("content-length")) > maxTile) return;
  const reader = response.clone().body!.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > maxTile) {
      void reader.cancel().catch(() => {});
      return;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function cacheable(response: Response): Promise<Tile | undefined> {
  const h = response.headers;
  if (
    response.status !== 200 ||
    !binary.test(h.get("content-type") ?? "") ||
    h.has("set-cookie") ||
    h.has("content-range")
  )
    return;
  const policy = h.get("cache-control") ?? "";
  if (!/(?:^|,)\s*public\s*(?:,|$)/i.test(policy) || /\b(private|no-store)\b/i.test(policy)) return;
  // Cookie is always stripped, including on requests that revalidate.
  if (
    (h.get("vary") ?? "")
      .toLowerCase()
      .split(",")
      .map((s) => s.trim())
      .some((s) => s && s !== "cookie" && !variants.includes(s))
  )
    return;
  const lifetime = Number(
    /(?:^|,)\s*s-maxage=(\d+)\s*(?:,|$)/i.exec(policy)?.[1] ??
      /(?:^|,)\s*max-age=(\d+)\s*(?:,|$)/i.exec(policy)?.[1] ??
      0,
  );
  const age = Math.max(
    Number(h.get("age") ?? 0),
    Math.floor((Date.now() - (Date.parse(h.get("date") ?? "") || Date.now())) / 1000),
  );
  const ttl = /\bno-cache\b/i.test(policy) ? 0 : Math.min(86400, lifetime - age);
  if (!Number.isFinite(age) || !Number.isFinite(ttl) || (ttl <= 0 && !h.get("etag") && !h.get("last-modified"))) return;
  const bytes = await collect(response);
  if (!bytes) return;
  // Fetch has decoded the representation. Avoid retaining transport headers.
  const headers = new Headers();
  for (const name of [
    "cache-control",
    "content-type",
    "content-language",
    "etag",
    "last-modified",
    "vary",
    "expires",
  ]) {
    const value = h.get(name);
    if (value) headers.set(name, value);
  }
  return { bytes, headers, age, ttl, saved: Date.now() };
}

// A follower's deadline or disconnect must not wait for, or cancel, the original fetch.
async function waitForTile(loading: Promise<Tile | undefined>, signal?: AbortSignal | null) {
  if (!signal) return loading;
  signal.throwIfAborted();
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => {
      reject(signal.reason instanceof Error ? signal.reason : new DOMException("Aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([loading, aborted]);
  } finally {
    if (onAbort) signal.removeEventListener("abort", onAbort);
  }
}

/** Only for server-selected public tile endpoints, after rate limiting. */
export async function fetchMapTile(url: URL, init: RequestInit, transport = fetch): Promise<Response> {
  init.signal?.throwIfAborted();
  const incoming = new Headers(init.headers);
  const headers = new Headers();
  for (const name of [
    ...variants,
    "authorization",
    "range",
    "if-range",
    "if-match",
    "if-none-match",
    "if-modified-since",
    "if-unmodified-since",
    "cache-control",
    "pragma",
  ]) {
    const value = incoming.get(name);
    if (value !== null) headers.set(name, value);
  }
  const request = { ...init, headers };
  if (
    (init.method ?? "GET") !== "GET" ||
    [...headers.keys()].some((name) => name.startsWith("if-") || ["range", "pragma", "cache-control"].includes(name))
  )
    return transport(url, request);
  const key = createHash("sha256")
    .update(JSON.stringify([url.href, ...headers]))
    .digest("hex");
  const existing = tiles.get(key);
  if (existing && Date.now() - existing.saved < existing.ttl * 1000) {
    tiles.delete(key);
    tiles.set(key, existing);
    return responseFor(existing);
  }
  const loading = pending.get(key);
  if (loading) {
    const tile = await waitForTile(loading, init.signal);
    init.signal?.throwIfAborted();
    return tile ? responseFor(tile) : transport(url, request);
  }
  if (pending.size >= 32) return transport(url, request);
  let resolve!: (value: Tile | undefined) => void;
  const promise = new Promise<Tile | undefined>((done) => {
    resolve = done;
  });
  pending.set(key, promise);
  let tile: Tile | undefined;
  try {
    const etag = existing?.headers.get("etag");
    const modified = existing?.headers.get("last-modified");
    if (etag) headers.set("if-none-match", etag);
    else if (modified) headers.set("if-modified-since", modified);
    remove(key);
    let response = await transport(url, request);
    if (existing && (etag || modified) && response.status === 304) {
      const combined = new Headers(existing.headers);
      for (const [name, value] of response.headers) combined.set(name, value);
      response = new Response(existing.bytes, { headers: combined });
    }
    tile = await cacheable(response);
    if (!tile) return response;
    void response.body?.cancel().catch(() => {});
    while (tiles.size >= maxEntries || size + tile.bytes.byteLength > maxBytes) remove(tiles.keys().next().value!);
    tiles.set(key, tile);
    size += tile.bytes.byteLength;
    return responseFor(tile);
  } finally {
    pending.delete(key);
    resolve(tile);
  }
}
