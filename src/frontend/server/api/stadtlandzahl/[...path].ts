import { resolveMunicipality } from "~/server/utils/municipalityDirectory";
import { fetchMapTile, isMapTile } from "../../utils/mapTileCache";
import type { H3Event } from "h3";
import { readUpstreamReason, upstreamFailure } from "../../utils/upstreamFailure";
import { requestLog } from "../../utils/securityLogging";
import { isStadtlandzahlAvailabilityStatus, stadtlandzahlRouteFamily } from "../../utils/stadtlandzahlAvailability";
import { rateLimit } from "../../utils/rateLimit";
import {
  stadtlandzahlCacheKey,
  readStadtlandzahlResponse,
  revalidatedStadtlandzahlResponse,
  storeStadtlandzahlResponse,
  forgetStadtlandzahlResponse,
  staleStadtlandzahlResponse,
} from "../../utils/stadtlandzahlResponseCache";
const REQUEST_HEADERS_TO_REMOVE = [
  "accept-encoding",
  "authorization",
  "connection",
  "content-length",
  "cookie",
  "host",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
];

const RESPONSE_HEADERS = [
  "age",
  "cache-control",
  "content-type",
  "content-language",
  "etag",
  "last-modified",
  "vary",
  "accept-ranges",
  "content-range",
  "expires",
];

function isJson(contentType: string | null): boolean {
  return Boolean(contentType && (contentType.includes("application/json") || contentType.includes("+json")));
}

function getIncomingHeaders(event: H3Event): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(event.node.req.headers)) {
    if (Array.isArray(value)) {
      for (const item of value) headers.append(name, item);
    } else if (value !== undefined) headers.set(name, value);
  }
  return headers;
}

async function readIncomingBody(event: H3Event): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of event.node.req as AsyncIterable<Buffer | string>) {
    bytes += Buffer.byteLength(chunk);
    if (bytes > 65536) throw createError({ statusCode: 413, statusMessage: "Render request too large" });
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

// Only allow safe HTTP methods — reject write methods before reading body.
const ALLOWED_METHODS = new Set(["GET", "HEAD", "POST"]);

// Route allowlist: only proxy to known upstream API paths.
const ALLOWED_UPSTREAM_PREFIXES = [
  "/api/areas",
  "/api/histograms",
  "/api/collections",
  "/api/manifests",
  "/api/renders",
  "/api/render",
  "/api/search",
  "/api/health",
];

function isUpstreamAllowed(path: string): boolean {
  return ALLOWED_UPSTREAM_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix + "/"));
}

export default defineEventHandler(async (event) => {
  // Rate limit: see server/utils/rateLimitConfig.ts
  if (!(await rateLimit(event, "stadtlandzahl"))) {
    throw createError({ statusCode: 429, statusMessage: "Too many requests" });
  }
  const method = (event.method ?? event.node?.req?.method ?? "GET").toUpperCase();
  if (!ALLOWED_METHODS.has(method)) {
    throw createError({ statusCode: 405, statusMessage: "Method not allowed" });
  }

  const proxyPrefix = "/api/stadtlandzahl";
  // event.req.url is relative in this project's Nitro/H3 runtime, while
  // event.path consistently contains the path and query string.
  const requestPath = event.path ?? "/";
  const requestUrl = new URL(requestPath, "http://stadtlandzahl-proxy.local");
  let upstreamPath = requestUrl.pathname.startsWith(proxyPrefix)
    ? requestUrl.pathname.slice(proxyPrefix.length) || "/"
    : "/";
  const code = /^\/api\/areas\/(\d{12})(?=\/|$)/.exec(upstreamPath)?.[1];
  if (code) upstreamPath = upstreamPath.replace(code, (await resolveMunicipality(code)).area);

  if (!isUpstreamAllowed(upstreamPath)) {
    throw createError({ statusCode: 403, statusMessage: "Upstream route not allowed" });
  }

  // Overview tiles are bounded cached reads; contexts and member queries are
  // independently limited so map movement cannot consume their allowance.
  let canonicalReadPath: string;
  try {
    canonicalReadPath = decodeURIComponent(upstreamPath).replace(/\/?$/, "/");
  } catch {
    throw createError({ statusCode: 400, statusMessage: "Invalid upstream path" });
  }
  if (/^\/api\/collections\/[^/]+\/overview\/(?:municipalities\/|regions\/)?$/.test(canonicalReadPath)) {
    const key = canonicalReadPath.endsWith("/municipalities/")
      ? requestUrl.searchParams.has("q")
        ? "municipality-overview-search"
        : "municipality-overview-members"
      : canonicalReadPath.endsWith("/regions/")
        ? "municipality-overview-regions"
        : "municipality-overview";
    if (!(await rateLimit(event, key))) throw createError({ statusCode: 429, statusMessage: "Too many requests" });
  }

  if (method === "POST" && !/^\/api\/(?:render\/?|collections\/[^/]+\/render\/?)$/.test(upstreamPath)) {
    throw createError({ statusCode: 405, statusMessage: "Only read-only render POST requests are allowed" });
  }
  const requestHeaders = getIncomingHeaders(event);
  for (const header of REQUEST_HEADERS_TO_REMOVE) requestHeaders.delete(header);

  // Browsers can advertise zstd, which Node's fetch does not reliably decode.
  // Request gzip explicitly: undici decodes it before we inspect or forward the
  // response body, while still keeping the upstream transfer compact.
  requestHeaders.set("accept-encoding", "gzip");

  const authorization = getStadtlandzahlAuthorization();
  if (authorization) requestHeaders.set("authorization", authorization);

  const hasBody = !["GET", "HEAD"].includes(method.toUpperCase());
  const body = hasBody ? await readIncomingBody(event) : undefined;

  const resource = stadtlandzahlRouteFamily(upstreamPath);
  const retryable = method === "GET" || method === "HEAD";
  const configuredOrigins = getStadtlandzahlBaseUrls();
  const origins = (retryable ? configuredOrigins : configuredOrigins.slice(0, 1)).map((origin) => {
    const target = resolveStadtlandzahlUrl(`${upstreamPath}${requestUrl.search}`, undefined, origin);
    const key = method === "GET" ? stadtlandzahlCacheKey(upstreamPath, target, requestHeaders) : undefined;
    return { target, key };
  });
  // Cold detail tiles can build a disposable spatial index once per published municipality.
  const detailTile =
    /^\/api\/collections\/(?:cycleway-infrastructure|public-transport-scores)\/maps\/[^/]+\/tiles\/\d+\/\d+\/\d+\.pbf$/.test(
      upstreamPath,
    );
  const deadline = performance.now() + (detailTile ? 30_000 : 10_000);
  let upstreamResponse: Response | undefined;
  let upstreamText: string | undefined;
  let responseCacheKey: string | undefined;
  let stale: Response | undefined;
  let upstreamTimedOut = false;
  let attemptedStatus: number | undefined;
  for (const [index, { target, key }] of origins.entries()) {
    const remaining = Math.floor(deadline - performance.now());
    if (remaining <= 0) break;
    const cached = readStadtlandzahlResponse(key);
    const upstreamHeaders = new Headers(requestHeaders);
    if (cached) {
      const headers = new Headers(cached.headers);
      const etag = headers.get("etag");
      const modified = headers.get("last-modified");
      if (etag) upstreamHeaders.set("if-none-match", etag);
      else if (modified) upstreamHeaders.set("if-modified-since", modified);
    }
    const started = performance.now();
    // A request can finish sending long before its response. Only an unfinished
    // response closing means the caller has gone away.
    const downstream = event.node.res;
    if (downstream?.destroyed) return new Response(null, { status: 499 });
    const disconnect = new AbortController();
    const onClose = () => {
      if (!downstream.writableFinished) disconnect.abort();
    };
    downstream?.once("close", onClose);
    const timeout = AbortSignal.timeout(Math.max(1, Math.floor(remaining / (origins.length - index))));
    try {
      const requestTile = isMapTile(upstreamPath);
      const options = {
        method,
        headers: upstreamHeaders,
        ...(body ? { body: Uint8Array.from(body) } : {}),
        redirect: "manual",
        signal: AbortSignal.any([timeout, disconnect.signal]),
      } satisfies RequestInit;
      let response = requestTile ? await fetchMapTile(target, options, fetch) : await fetch(target, options);
      if (cached && response.status === 304) response = revalidatedStadtlandzahlResponse(response, cached);

      if (response.status >= 400) {
        const reason = await readUpstreamReason(response);
        requestLog(event, response.status >= 500 ? "warn" : "info", "nuxt.stadtlandzahl.upstream_failed", {
          resource,
          status: response.status,
          reason,
          durationMs: performance.now() - started,
          failureKind: "upstream",
        });
      }
      if (isStadtlandzahlAvailabilityStatus(response.status)) {
        attemptedStatus = response.status;
        if (retryable) stale ??= staleStadtlandzahlResponse(cached);
        if (index < origins.length - 1) continue;
      } else if (response.status !== 200) {
        forgetStadtlandzahlResponse(key);
      }

      if (response.status >= 400 && response.status < 500) {
        stale = undefined;
        for (const origin of origins) forgetStadtlandzahlResponse(origin.key);
      }
      if (response.ok && method !== "HEAD" && isJson(response.headers.get("content-type")) && response.body) {
        upstreamText = await response.text();
      }
      upstreamResponse = response;
      responseCacheKey = key;
      if (index > 0 && response.ok) {
        requestLog(event, "info", "nuxt.stadtlandzahl.fallback_succeeded", {
          resource,
          status: response.status,
          durationMs: performance.now() - started,
        });
      }
      break;
    } catch {
      if (disconnect.signal.aborted) return new Response(null, { status: 499 });
      upstreamTimedOut ||= timeout.aborted;
      if (retryable) stale ??= staleStadtlandzahlResponse(cached);
      requestLog(event, "warn", "nuxt.stadtlandzahl.upstream_failed", {
        resource,
        durationMs: performance.now() - started,
        failureKind: timeout.aborted ? "timeout" : "network",
      });
    } finally {
      downstream?.off("close", onClose);
    }
  }

  if (stale && (!upstreamResponse || isStadtlandzahlAvailabilityStatus(upstreamResponse.status))) {
    if (upstreamResponse && !upstreamResponse.bodyUsed) void upstreamResponse.body?.cancel().catch(() => {});
    requestLog(event, "warn", "nuxt.stadtlandzahl.stale_response", { resource, status: attemptedStatus });
    return stale;
  }
  if (!upstreamResponse) return upstreamFailure(event, attemptedStatus ?? (upstreamTimedOut ? 504 : 502));
  if (upstreamResponse.status >= 400) {
    // SLZ uses server credentials. A failed upstream login cannot be resolved by a browser challenge.
    return upstreamFailure(event, upstreamResponse.status === 401 ? 502 : upstreamResponse.status);
  }

  const responseHeaders = new Headers({
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "sandbox; default-src 'none'; frame-ancestors 'none'",
  });
  for (const name of RESPONSE_HEADERS) {
    const value = upstreamResponse.headers.get(name);
    if (value !== null) responseHeaders.set(name, value);
  }

  const location = upstreamResponse.headers.get("location");
  if (location) {
    const rewritten = rewriteStadtlandzahlUrl(location);
    if (rewritten.startsWith(proxyPrefix + "/")) responseHeaders.set("location", rewritten);
    else if (location.startsWith("/api/") && isUpstreamAllowed(location.split("?")[0]!)) {
      responseHeaders.set("location", proxyPrefix + location);
    }
  }
  if (!upstreamResponse.ok && upstreamResponse.status !== 304) {
    void upstreamResponse.body?.cancel().catch(() => {});
    const redirect = responseHeaders.get("location");
    if ([301, 302, 303, 307, 308].includes(upstreamResponse.status) && redirect) {
      const resolved = new URL(redirect, requestUrl);
      if (
        resolved.origin === requestUrl.origin &&
        resolved.pathname.startsWith(proxyPrefix + "/") &&
        isUpstreamAllowed(resolved.pathname.slice(proxyPrefix.length))
      ) {
        return new Response(null, { status: upstreamResponse.status, headers: responseHeaders });
      }
    }
    requestLog(event, "warn", "nuxt.stadtlandzahl.redirect_rejected", {
      resource,
      status: upstreamResponse.status,
      failureKind: "validation",
    });
    return upstreamFailure(event, 502);
  }

  let responseBody: BodyInit | null = upstreamResponse.body;
  if (upstreamText !== undefined) {
    const text = upstreamText;
    if (text) {
      try {
        responseBody = JSON.stringify(rewriteStadtlandzahlPayload(JSON.parse(text)));
      } catch {
        requestLog(event, "warn", "nuxt.stadtlandzahl.decode_failed", { resource, failureKind: "validation" });
        forgetStadtlandzahlResponse(responseCacheKey);
        return upstreamFailure(event, 502);
      }
    } else {
      responseBody = null;
    }
  }

  const response = new Response(responseBody, {
    status: upstreamResponse.status,
    headers: responseHeaders,
  });
  if (typeof responseBody === "string" && !upstreamResponse.headers.has("set-cookie")) {
    storeStadtlandzahlResponse(responseCacheKey, upstreamPath, response, responseBody);
  } else {
    forgetStadtlandzahlResponse(responseCacheKey);
  }
  return response;
});
