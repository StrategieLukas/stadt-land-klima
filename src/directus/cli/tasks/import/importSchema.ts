import path from "path";
import createDirectusClient from "../shared/createDirectusClient.ts";
import type { CliClient, TaskOptions } from "../shared/models.ts";
import { errorMessage, errorMessages, RecordSchema } from "../shared/models.ts";
import readYamlFile from "../shared/readYamlFile.ts";
import readYamlFiles from "../shared/readYamlFiles.ts";
import { readRoleIdsByName, resolveRoleReferences, ROLE_REFERENCE } from "../shared/roleReferences.ts";

class SchemaImportError extends Error {
  label = "Schema import";
  status?: number;
  body = "";
  retryAfterMs: number | null = null;
  retryable = false;
}

const RETRYABLE_SCHEMA_STATUSES = new Set([408, 429, 502, 503, 504]);

function readPositiveInt(value: string | undefined, fallback: number) {
  const parsed = Number.parseInt(value ?? "", 10);

  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function readNonNegativeInt(value: string | undefined, fallback: number) {
  const parsed = Number.parseInt(value ?? "", 10);

  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function getRetryConfig() {
  return {
    attempts: readPositiveInt(process.env.DIRECTUS_SCHEMA_IMPORT_MAX_ATTEMPTS, 6),
    applyDelayMs: readNonNegativeInt(process.env.DIRECTUS_SCHEMA_IMPORT_APPLY_DELAY_MS, 1000),
    baseDelayMs: readPositiveInt(process.env.DIRECTUS_SCHEMA_IMPORT_RETRY_DELAY_MS, 2000),
    maxDelayMs: readPositiveInt(process.env.DIRECTUS_SCHEMA_IMPORT_MAX_RETRY_DELAY_MS, 30000),
  };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterMs(headerValue: string | null) {
  if (!headerValue) {
    return null;
  }

  const seconds = Number.parseInt(headerValue, 10);
  if (Number.isFinite(seconds)) {
    return seconds * 1000;
  }

  const date = Date.parse(headerValue);
  if (!Number.isNaN(date)) {
    return Math.max(date - Date.now(), 0);
  }

  return null;
}

function getRetryDelayMs(attempt: number, retryAfterMs: number | null, retryConfig: ReturnType<typeof getRetryConfig>) {
  if (retryAfterMs !== null) {
    return Math.min(retryAfterMs, retryConfig.maxDelayMs);
  }

  const delay = retryConfig.baseDelayMs * 2 ** (attempt - 1);

  return Math.min(delay, retryConfig.maxDelayMs);
}

function getErrorSummary(body: string) {
  if (!body.trim()) {
    return "";
  }

  try {
    const parsed: unknown = JSON.parse(body);
    const summary = errorMessages(parsed);
    if (summary) return summary;
  } catch (err) {
    // Fall back to a compact raw response below.
  }

  return body.replace(/\s+/g, " ").substring(0, 200);
}

function createSchemaRequestError(label: string, status: number, body: string, retryAfterMs: number | null) {
  const summary = getErrorSummary(body);
  const error = new SchemaImportError(
    summary ? `${label} failed with HTTP ${status}: ${summary}` : `${label} failed with HTTP ${status}`,
  );

  error.label = label;
  error.status = status;
  error.body = body;
  error.retryAfterMs = retryAfterMs;
  error.retryable = RETRYABLE_SCHEMA_STATUSES.has(status);

  return error;
}

function createSchemaNetworkError(label: string, cause: unknown) {
  const error = new SchemaImportError(`${label} request failed: ${errorMessage(cause)}`);

  error.label = label;
  error.cause = cause;
  error.retryable = true;

  return error;
}

function createSchemaParseError(label: string, status: number, body: string, cause: unknown) {
  const error = new SchemaImportError(`Failed to parse ${label.toLowerCase()} response: ${errorMessage(cause)}`);

  error.label = label;
  error.status = status;
  error.body = body;
  error.retryable = false;

  return error;
}

async function postSchemaRequest(label: string, url: string, body: unknown) {
  let response;

  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.CLI_DIRECTUS_STATIC_TOKEN}`,
      },
      body: JSON.stringify(body),
    });
  } catch (err) {
    throw createSchemaNetworkError(label, err);
  }

  const responseText = await response.text();

  if (!response.ok) {
    throw createSchemaRequestError(
      label,
      response.status,
      responseText,
      parseRetryAfterMs(response.headers.get("retry-after")),
    );
  }

  return {
    status: response.status,
    text: responseText,
  };
}

function logFinalSchemaError(err: unknown) {
  if (err instanceof SchemaImportError && err.status) {
    if (err.message) {
      console.error(err.message);
    }

    console.error(`${err.label} error:`, err.status, err.body);
    return;
  }

  console.error(err);
}

function getRetryReason(err: SchemaImportError) {
  if (!err.status) {
    return `failed: ${err.message}`;
  }

  const summary = getErrorSummary(err.body);

  return `returned HTTP ${err.status}${summary ? ` (${summary})` : ""}`;
}

async function runSchemaImport(
  src: string,
  options: TaskOptions & { requireRoleReferences?: boolean },
  client: CliClient,
  retryConfig: ReturnType<typeof getRetryConfig>,
) {
  const header = readYamlFile(path.join(src, "header.yaml"), RecordSchema);
  const collections = readYamlFiles(path.join(src, "collections"), RecordSchema);
  const yamlFields = readYamlFiles(path.join(src, "fields"), RecordSchema);
  // Only read roles when a field condition names one.
  const roleReferences = JSON.stringify(yamlFields).includes(ROLE_REFERENCE)
    ? resolveRoleReferences(yamlFields, await readRoleIdsByName(client))
    : { fields: yamlFields, unresolved: [] as string[] };
  if (roleReferences.unresolved.length && options.requireRoleReferences)
    throw new Error(`Field conditions name unknown roles: ${roleReferences.unresolved.join(", ")}`);
  const fields = roleReferences.fields;
  const relations = readYamlFiles(path.join(src, "relations"), RecordSchema);
  const schema = Object.assign({}, header, {
    collections: collections,
    fields: fields,
    relations: relations,
  });

  if (options.verbose) {
    console.info("Applying schema...");
  }

  // Use REST API directly for schema operations
  const directusBaseUrl = `${client.url.toString().replace(/\/+$/, "")}/`;
  let diffUrl = new URL("schema/diff?force=true", directusBaseUrl).toString();
  let applyUrl = new URL("schema/apply?force=true", directusBaseUrl).toString();

  // First, try schema/diff
  const diffResponse = await postSchemaRequest("Schema diff", diffUrl, schema);

  // Handle 204 No Content (schema already matches)
  if (diffResponse.status === 204 || !diffResponse.text.trim()) {
    if (options.verbose) {
      console.info("No schema differences. Done.");
    }
    return roleReferences.unresolved;
  }

  let diffData;

  try {
    diffData = JSON.parse(diffResponse.text);
  } catch (e) {
    throw createSchemaParseError("Schema diff", diffResponse.status, diffResponse.text.substring(0, 500), e);
  }

  const diff = RecordSchema.parse(diffData).data;

  // If no differences, exit early
  if (!diff) {
    if (options.verbose) {
      console.info("No schema differences. Done.");
    }
    return roleReferences.unresolved;
  }

  if (options.verbose) {
    console.info("Schema differences found. Applying...");
  }

  if (retryConfig.applyDelayMs > 0) {
    if (options.verbose) {
      console.info(`Waiting ${(retryConfig.applyDelayMs / 1000).toFixed(1)}s before applying schema...`);
    }
    await sleep(retryConfig.applyDelayMs);
  }

  const applyResponse = await postSchemaRequest("Schema apply", applyUrl, diff);

  // Handle 204 No Content for apply as well
  if (applyResponse.status !== 204 && applyResponse.text.trim()) {
    try {
      const applyData = JSON.parse(applyResponse.text);
      if (options.verbose) {
        console.info("Schema apply response:", applyData);
      }
    } catch (e) {
      // Non-JSON response is OK
    }
  }

  if (options.verbose) {
    console.info("Schema imported.");
  }
  return roleReferences.unresolved;
}

/**
 * Applies the YAML schema. Returns role names referenced by field conditions that
 * do not exist yet; import them first or rerun with `requireRoleReferences`.
 */
async function importSchema(
  src: string,
  options: TaskOptions & { requireRoleReferences?: boolean } = {},
): Promise<string[]> {
  const client = createDirectusClient();
  const retryConfig = getRetryConfig();

  try {
    for (let attempt = 1; attempt <= retryConfig.attempts; attempt++) {
      try {
        return await runSchemaImport(src, options, client, retryConfig);
      } catch (err) {
        if (!(err instanceof SchemaImportError) || !err.retryable || attempt === retryConfig.attempts) {
          logFinalSchemaError(err);
          throw err;
        }

        const delayMs = getRetryDelayMs(attempt, err.retryAfterMs ?? null, retryConfig);

        console.warn(
          `${err.label} ${getRetryReason(err)}. Retrying schema import in ${(delayMs / 1000).toFixed(1)}s (${attempt + 1}/${retryConfig.attempts})...`,
        );
        await sleep(delayMs);
      }
    }
    throw new Error("Schema import did not run");
  } catch (err) {
    console.error(err);
    throw err;
  }
}

export default importSchema;
