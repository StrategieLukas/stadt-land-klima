import { readRoles } from "@directus/sdk";
import type { CliClient } from "./models.ts";

/**
 * Field conditions in YAML name roles as `$ROLE:<name>` because role UUIDs differ
 * between databases; roles themselves are imported by name. The importer turns the
 * names into this database's UUIDs and the exporter turns them back.
 */
export const ROLE_REFERENCE = "$ROLE:";

type Field = Record<string, unknown> & { meta?: unknown };

function mapStrings(value: unknown, map: (text: string) => string): unknown {
  if (typeof value === "string") return map(value);
  if (Array.isArray(value)) return value.map((entry) => mapStrings(entry, map));
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, mapStrings(entry, map)]));
  return value;
}

function mapConditions(fields: Field[], map: (text: string) => string): Field[] {
  return fields.map((field) => {
    const meta = field.meta;
    if (!meta || typeof meta !== "object" || !("conditions" in meta) || !meta.conditions) return field;
    return { ...field, meta: { ...meta, conditions: mapStrings(meta.conditions, map) } };
  });
}

export async function readRoleIdsByName(client: CliClient): Promise<Map<string, string>> {
  const roles = await client.request(readRoles({ limit: -1, fields: ["id", "name"] }));
  return new Map(roles.map((role) => [String(role.name), String(role.id)]));
}

/** Replaces known `$ROLE:<name>` references in field conditions and reports names that are not roles yet. */
export function resolveRoleReferences(fields: Field[], idsByName: Map<string, string>) {
  const unresolved = new Set<string>();
  const resolved = mapConditions(fields, (text) => {
    if (!text.startsWith(ROLE_REFERENCE)) return text;
    const name = text.slice(ROLE_REFERENCE.length);
    const id = idsByName.get(name);
    if (!id) unresolved.add(name);
    return id ?? text;
  });
  return { fields: resolved, unresolved: [...unresolved].sort() };
}

/** Replaces role UUIDs in field conditions with `$ROLE:<name>` references for export. */
export function nameRoleReferences(fields: Field[], idsByName: Map<string, string>): Field[] {
  const namesById = new Map([...idsByName].map(([name, id]) => [id, name]));
  return mapConditions(fields, (text) => {
    const name = namesById.get(text);
    return name === undefined ? text : ROLE_REFERENCE + name;
  });
}
