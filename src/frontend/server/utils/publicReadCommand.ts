import { readItems, withSearch } from "@directus/sdk";
import type { createDirectusServerClient } from "./directusServerClient";

type PublicReadCommand = Parameters<ReturnType<typeof createDirectusServerClient>["request"]>[0];

export type PublicItemsQuery = {
  fields?: (string | Record<string, unknown>)[];
  filter?: Record<string, unknown> | undefined;
  sort?: string[] | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
};

// An encoded byte can take three URL characters. Leave room in the CMS's
// 16 KiB HTTP parser budget for credentials, headers and the collection path.
const maxGetQueryBytes = 4096;

/** Keep large filters in the private Directus request body, including on each results page. */
export function publicReadCommand(collection: string, query: PublicItemsQuery) {
  const command: PublicReadCommand = readItems(collection, query);
  return Buffer.byteLength(JSON.stringify(query)) > maxGetQueryBytes ? withSearch(command) : command;
}
