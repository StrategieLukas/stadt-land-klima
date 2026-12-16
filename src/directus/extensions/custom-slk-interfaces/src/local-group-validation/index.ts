import { createError } from "@directus/errors";
import type { FilterHandler } from "@directus/types";
import { defineHook } from "@directus/extensions-sdk";

const GroupEditorRequired = createError(
  "LOCAL_GROUP_EDITOR_REQUIRED",
  "Diese Zuordnung ist der Redaktion vorbehalten.",
  403,
);
const InvalidLocalGroup = createError("INVALID_LOCAL_GROUP", "Ungültiger Link, Status oder Logodatei.", 400);
const InvalidGroupArea = createError(
  "INVALID_LOCAL_GROUP_AREA",
  "Bitte gib einen gültigen Regionalschlüssel ein.",
  400,
);
const ImmutableAssignment = createError(
  "IMMUTABLE_LOCAL_GROUP_AREA",
  "Lege für einen anderen Ort eine neue Zuordnung an.",
  400,
);
const AreaUnavailable = createError(
  "LOCAL_GROUP_AREA_UNAVAILABLE",
  "Das Ortsverzeichnis ist gerade nicht erreichbar.",
  503,
);
const arsPattern = /^(0[1-9]|1[0-6])\d{10}$/;
const uuidPattern = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const logoTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/svg+xml"]);

export default defineHook(({ filter }, { env }) => {
  const base = (env.DATA_PAGE_CATALOG_BASE_URL || "http://frontend:3000").replace(/\/+$/, "");

  filter<Record<string, unknown>>("local_group_areas.items.create", async (payload, _meta, { accountability }) => {
    if (accountability && !accountability.admin) throw new GroupEditorRequired();
    const ars = typeof payload.ars === "string" ? payload.ars.trim() : "";
    const group = payload.group_id;
    if (!arsPattern.test(ars) || typeof group !== "string" || !uuidPattern.test(group)) throw new InvalidGroupArea();
    let value: unknown;
    try {
      const url = new URL("/api/area-by-slug", base);
      url.searchParams.set("slug", ars);
      const response = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: "error" });
      if (!response.ok) throw new AreaUnavailable();
      value = await response.json();
    } catch {
      throw new AreaUnavailable();
    }

    const area = value as { ars?: unknown; name?: unknown; slug?: unknown } | null;
    if (area?.ars !== ars || typeof area.name !== "string" || !area.name.trim() || area.name.length > 255) {
      throw new InvalidGroupArea();
    }
    const slug = typeof area.slug === "string" && /^[a-z0-9-]{1,160}$/.test(area.slug) ? area.slug : null;
    return { ...payload, ars, area_name: area.name, area_slug: slug, assignment_key: `${group.toLowerCase()}:${ars}` };
  });

  filter("local_group_areas.items.update", () => {
    throw new ImmutableAssignment();
  });

  const validateGroup: FilterHandler<Record<string, unknown>> = async (payload, meta, { database }) => {
    if ("name" in payload) {
      if (typeof payload.name !== "string" || !payload.name.trim()) throw new InvalidLocalGroup();
      payload.name = payload.name.trim();
    }
    if ("url" in payload) {
      const value = typeof payload.url === "string" ? payload.url.trim() : "";
      const url = URL.parse(value);
      if (!/^https?:\/\//i.test(value) || !url || url.username || url.password) throw new InvalidLocalGroup();
      payload.url = value;
    }
    if ("status" in payload && !["draft", "published", "archived"].includes(String(payload.status))) {
      throw new InvalidLocalGroup();
    }
    if (!("status" in payload) && !("logo" in payload)) return payload;

    const keys = Array.isArray(meta.keys) ? meta.keys : [];
    const current: { status: string; logo: string | null }[] = keys.length
      ? await database("local_groups").select("status", "logo").whereIn("id", keys)
      : [{ status: "draft", logo: null }];
    const logos = new Set<string>();
    for (const row of current) {
      const logo = "logo" in payload ? payload.logo : row.logo;
      if (logo == null && (payload.status ?? row.status) !== "published") continue;
      if (typeof logo !== "string" || !uuidPattern.test(logo)) throw new InvalidLocalGroup();
      logos.add(logo);
    }
    if (logos.size) {
      const allowed: { type: string }[] = await database("directus_files")
        .join("directus_folders", "directus_folders.id", "directus_files.folder")
        .where("directus_folders.name", "local_group_logos")
        .whereIn("directus_files.id", [...logos])
        .select("directus_files.type");
      if (allowed.length !== logos.size || allowed.some(({ type }) => !logoTypes.has(type)))
        throw new InvalidLocalGroup();
    }
    return payload;
  };
  filter("local_groups.items.create", validateGroup);
  filter("local_groups.items.update", validateGroup);
});
