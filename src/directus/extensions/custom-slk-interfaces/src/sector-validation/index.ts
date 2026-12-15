import { createError } from "@directus/errors";
import type { FilterHandler } from "@directus/types";
import { defineHook } from "@directus/extensions-sdk";
import { readSectorIcon } from "../../../shared/sectorIcon.ts";

const InvalidIcon = createError(
  "INVALID_SECTOR_ICON",
  "Wähle eine quadratische SVG-Datei im öffentlichen Ordner aus.",
  400,
);
const InvalidSlug = createError(
  "INVALID_SECTOR_SLUG",
  "Die Kennung darf Kleinbuchstaben, Zahlen und Bindestriche enthalten.",
  400,
);

export default defineHook(({ filter }, { env }) => {
  const uploads = String(env.STORAGE_LOCAL_ROOT || "/directus/uploads");
  const validate: FilterHandler<Record<string, unknown>> = async (payload, _meta, { database }) => {
    if (
      "slug" in payload &&
      (typeof payload.slug !== "string" ||
        payload.slug.length > 100 ||
        !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(payload.slug) ||
        payload.slug === "unassigned")
    ) {
      throw new InvalidSlug();
    }
    for (const name of ["icon", "icon_dark"]) {
      const id = payload[name];
      if (id == null) continue;
      if (typeof id !== "string" || !/^[\da-f-]{36}$/i.test(id)) throw new InvalidIcon();
      const file: Parameters<typeof readSectorIcon>[0] = await database("directus_files")
        .join("directus_folders", "directus_folders.id", "directus_files.folder")
        .where({ "directus_files.id": id, "directus_folders.name": "public" })
        .select("type", "storage", "filename_disk")
        .first();
      if (!(await readSectorIcon(file, uploads))) throw new InvalidIcon();
    }
    return payload;
  };
  filter("sectors.items.create", validate);
  filter("sectors.items.update", validate);
});
