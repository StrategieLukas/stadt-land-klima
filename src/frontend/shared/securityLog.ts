/** Portable allowlisted log records. Never pass request/error/domain objects to a log sink. */
export type LogLevel = "info" | "warn" | "error";
export type ActorType = "user" | "candidate" | "anonymous" | "system" | "unknown";
export const CLIENT_OPERATIONS = [
  "map_import",
  "map_features",
  "map_create",
  "map_load",
  "map_runtime",
  "map_component",
  "chart_component",
  "cms_page",
  "landing_page",
  "navigation",
  "hydration",
  "mounted",
  "setup",
  "render",
  "async",
  "runtime",
  "application",
] as const;
export type ClientOperation = (typeof CLIENT_OPERATIONS)[number];
export const CSP_SOURCES = [
  "inline",
  "eval",
  "wasm-eval",
  "data",
  "blob",
  "same_origin",
  "external",
  "extension",
  "unknown",
] as const;
export type LogDetails = {
  operation?: ClientOperation | (typeof CSP_SOURCES)[number] | undefined;
  userId?: unknown;
  failureKind?: "application" | "validation" | "network" | "timeout" | "configuration" | "upstream" | "unknown";
  actorType?: ActorType;
  requestId?: unknown;
  upstreamRequestId?: unknown;
  parentRequestId?: unknown;
  route?: unknown;
  method?: unknown;
  status?: unknown;
  durationMs?: unknown;
  resource?: unknown;
  resourceId?: unknown;
  count?: unknown;
  changedFields?: unknown;
  published?: unknown;
  previewEnabled?: unknown;
  percentageRated?: unknown;
  municipalityId?: unknown;
  catalogId?: unknown;
  outcome?: "success" | "rejected" | "failed" | "attempt";
  userAgent?: unknown;
};
const identifier = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
export function logId(value: unknown): string | number | null {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return value;
  return typeof value === "string" && (identifier.test(value) || /^\d{1,16}$/.test(value)) ? value : null;
}
const label = (value: unknown): string | undefined =>
  typeof value === "string" && /^[a-z][a-z\d_.-]{0,95}$/i.test(value) ? value : undefined;

/** Structured UA facts only: attacker text, addresses, URLs and credentials never enter the record. */
export function userAgentInfo(input: unknown) {
  const ua = typeof input === "string" ? input.slice(0, 2048) : "";
  const bot = /googlebot/i.test(ua)
    ? "google"
    : /bingbot/i.test(ua)
      ? "bing"
      : /duckduckbot/i.test(ua)
        ? "duckduckgo"
        : /applebot/i.test(ua)
          ? "apple"
          : /bot|crawl|spider|headless|playwright|puppeteer|selenium|curl|wget|python-requests/i.test(ua)
            ? "other"
            : null;
  const match = /(?:Edg|Firefox|Chrome|Version|curl|wget)\/(\d{1,4})\b/i.exec(ua);
  return {
    family: /Edg\//i.test(ua)
      ? "edge"
      : /Firefox\//i.test(ua)
        ? "firefox"
        : /Chrome\//i.test(ua)
          ? "chrome"
          : /Safari\//i.test(ua)
            ? "safari"
            : /curl\//i.test(ua)
              ? "curl"
              : /wget\//i.test(ua)
                ? "wget"
                : "other",
    major: match ? Number(match[1]) : null,
    os: /Android/i.test(ua)
      ? "android"
      : /iPhone|iPad/i.test(ua)
        ? "ios"
        : /Windows/i.test(ua)
          ? "windows"
          : /Macintosh|Mac OS/i.test(ua)
            ? "macos"
            : /Linux/i.test(ua)
              ? "linux"
              : "other",
    bot,
    suspicious:
      Array.from(ua).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) ||
      (typeof input === "string" && input.length > 2048),
  };
}
export function statusLevel(status: number): LogLevel {
  return status >= 500 ? "error" : [401, 403, 409, 429].includes(status) ? "warn" : "info";
}
export function securityRecord(event: string, details: LogDetails = {}) {
  const record: Record<string, unknown> = {
    event: label(event) ?? "logging.invalid_event",
    userId: logId(details.userId),
    actorType: details.actorType ?? (logId(details.userId) === null ? "system" : "user"),
  };
  const requestId = logId(details.requestId);
  if (requestId !== null) record.requestId = requestId;
  if (typeof details.parentRequestId === "string" && identifier.test(details.parentRequestId))
    record.parentRequestId = details.parentRequestId;
  const upstreamRequestId = logId(details.upstreamRequestId);
  if (typeof upstreamRequestId === "string" && identifier.test(upstreamRequestId)) {
    record.upstreamRequestId = upstreamRequestId;
  }
  // Routes must be static templates, never raw URLs or identifiers from the request.
  if (typeof details.route === "string" && /^\/[a-z_/:.*-]*$/i.test(details.route)) record.route = details.route;
  for (const key of ["method", "resource"] as const) {
    const value = label(details[key]);
    if (value) record[key] = value;
  }
  for (const key of ["status", "durationMs", "count"] as const) {
    const value = details[key];
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) record[key] = Math.floor(value);
  }
  const resourceId = logId(details.resourceId);
  if (resourceId !== null) record.resourceId = resourceId;
  if (details.changedFields && Array.isArray(details.changedFields)) {
    record.changedFields = details.changedFields.slice(0, 40).filter((field): field is string => !!label(field));
  }
  for (const key of ["published", "previewEnabled"] as const)
    if (typeof details[key] === "boolean") record[key] = details[key];
  if (typeof details.percentageRated === "number" && Number.isFinite(details.percentageRated))
    record.percentageRated = details.percentageRated;
  for (const key of ["municipalityId", "catalogId"] as const) {
    const id = logId(details[key]);
    if (id !== null) record[key] = id;
  }
  if (details.operation && [...CLIENT_OPERATIONS, ...CSP_SOURCES].includes(details.operation))
    record.operation = details.operation;
  if (details.failureKind) record.failureKind = details.failureKind;
  if (details.outcome) record.outcome = details.outcome;
  if (details.userAgent !== undefined) record.userAgent = userAgentInfo(details.userAgent);
  return record;
}

let serverReporter: ((event: string, level: LogLevel) => void) | undefined;
export function configureServerDiagnostics(report: (event: string, level: LogLevel) => void): void {
  serverReporter = report;
}
export const CLIENT_FAILURE_CATEGORIES = [
  "type",
  "reference",
  "range",
  "syntax",
  "chunk",
  "timeout",
  "abort",
  "navigation_cancelled",
  "validation",
  "network",
  "http_4xx",
  "http_5xx",
  "resize_observer",
  "opaque",
  "other",
] as const;
export type ClientFailureCategory = (typeof CLIENT_FAILURE_CATEGORIES)[number];

export function clientFailureCategory(error: unknown, message?: string): ClientFailureCategory {
  if (
    message === "ResizeObserver loop limit exceeded" ||
    message === "ResizeObserver loop completed with undelivered notifications."
  )
    return "resize_observer";
  if (!error && message === "Script error.") return "opaque";
  const status = observedStatus(error);
  if (status !== undefined) return status >= 500 ? "http_5xx" : "http_4xx";
  try {
    if (error && typeof error === "object") {
      switch (Reflect.get(error, "name")) {
        case "TypeError":
          return "type";
        case "ReferenceError":
          return "reference";
        case "RangeError":
          return "range";
        case "SyntaxError":
          return "syntax";
        case "ChunkLoadError":
          return "chunk";
        case "AbortError":
          return "abort";
        case "TimeoutError":
          return "timeout";
        case "ValidationError":
        case "ZodError":
          return "validation";
        case "NetworkError":
        case "FetchError":
          return "network";
      }
    }
  } catch {
    // Getters on thrown values can themselves throw.
  }
  return "other";
}

export function vueOperation(name: unknown, info?: string): ClientOperation {
  switch (name) {
    case "MapLibreRenderElement":
      return "map_component";
    case "VegaChart":
    case "CollectionVegaChart":
      return "chart_component";
    case "CmsPage":
      return "cms_page";
    case "BlokkliLandingPage":
    case "LandingPage":
      return "landing_page";
  }
  if (info === "setup function" || info === "https://vuejs.org/error-reference/#runtime-0") return "setup";
  if (info === "mounted hook" || info === "https://vuejs.org/error-reference/#runtime-m") return "mounted";
  return "render";
}

type ClientReporter = (event: string, category?: ClientFailureCategory, operation?: ClientOperation) => void;
let clientReporter: ClientReporter | undefined;
export function configureClientDiagnostics(report: ClientReporter): void {
  clientReporter = report;
}

/** Client console diagnostics contain fixed codes only, never error payloads or application data. */
export function clientDiagnostic(
  event: string,
  level: LogLevel = "warn",
  category?: ClientFailureCategory,
  operation?: ClientOperation,
): void {
  // Universal Vue/composable code also runs during SSR; use the active server request there.
  if (!("window" in globalThis) && serverReporter) {
    serverReporter(event, level);
    return;
  }
  const record = securityRecord(event, {
    actorType: "unknown",
    userAgent: typeof navigator === "undefined" ? "" : navigator.userAgent,
  });
  record.severity = level;
  clientReporter?.(String(record.event), category, operation);
  if (level === "error") console.error(record);
  else if (level === "warn") console.warn(record);
  else console.info(record);
}

function observedStatus(error: unknown): number | undefined {
  try {
    if (error && typeof error === "object") {
      for (const key of ["statusCode", "status", "status_code"]) {
        const value = Reflect.get(error, key) as unknown;
        if (typeof value === "number" && value >= 400 && value <= 599) return value;
      }
      if ("response" in error && error.response && typeof error.response === "object" && "status" in error.response) {
        const value = error.response.status;
        if (typeof value === "number" && value >= 400 && value <= 599) return value;
      }
    }
  } catch {
    /* Error objects are untrusted diagnostics, including their getters. */
  }
  return undefined;
}

export function errorStatus(error: unknown): number {
  return observedStatus(error) ?? 500;
}

export function clientFailure(event: string, error: unknown): void {
  clientDiagnostic(event, statusLevel(errorStatus(error)), clientFailureCategory(error));
}

export function failureKind(error: unknown): NonNullable<LogDetails["failureKind"]> {
  try {
    const name: unknown = error && typeof error === "object" ? Reflect.get(error, "name") : undefined;
    if (["ReferenceError", "TypeError", "RangeError", "SyntaxError"].includes(String(name))) return "application";
    if (["ZodError", "ValidationError"].includes(String(name))) return "validation";
    if (name === "FetchError" && error && typeof error === "object" && Reflect.get(error, "response"))
      return "upstream";
    if (["FetchError", "NetworkError"].includes(String(name))) return "network";
    if (["TimeoutError", "AbortError"].includes(String(name))) return "timeout";
  } catch {
    /* Never inspect arbitrary exception text or getters. */
  }
  return "unknown";
}
