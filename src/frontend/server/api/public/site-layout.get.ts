import { z } from "zod";
import { SiteLayoutSchema, WebsiteSettingsSchema } from "~/shared/contracts/navigation";
import { coalescePublicRead } from "../../utils/coalescePublicRead";
import { parseCms } from "~/server/utils/parseCms";
import { cmsRows, cmsRecord } from "~/server/utils/cmsValue";
import { readItems, readSingleton } from "@directus/sdk";
import { defineEventHandler, setResponseHeader } from "h3";
import { createDirectusServerClient } from "../../utils/directusServerClient";

type Row = Record<string, unknown>;

function pick(row: Row, fields: string[]): Row {
  return Object.fromEntries(fields.map((field) => [field, row[field] ?? null]));
}

const pageFields = ["id", "slug", "name", "sort_order", "menus", "icon_svg", "render_mode"];

// The server identity can see more files than anonymous visitors can load.
const publicLogo = z
  .object({
    id: z.uuid(),
    type: z.enum(["image/jpeg", "image/png", "image/webp", "image/svg+xml"]),
    folder: z.object({ name: z.literal("public") }),
  })
  .transform((file) => file.id)
  .nullable()
  .catch(null);
const cmsSettings = WebsiteSettingsSchema.extend({ logo: publicLogo, logo_dark: publicLogo });
const settingsFields = cmsSettings
  .keyof()
  .options.flatMap((field) =>
    field === "logo" || field === "logo_dark" ? [`${field}.id`, `${field}.type`, `${field}.folder.name`] : [field],
  );

const readPublished = coalescePublicRead(async (event) => {
  const client = createDirectusServerClient(event);

  const [pages, navigationConfig, websiteSettings] = await Promise.all([
    // Pages: published only (enforced by policy), sorted
    client
      .request(
        readItems("pages", {
          fields: pageFields,
          sort: ["sort_order"],
          filter: { status: { _eq: "published" } },
          limit: -1,
        }),
      )
      .then(cmsRows),
    // Navigation config singleton
    client
      .request(
        readSingleton("navigation_config", {
          fields: ["header_items", "footer_columns"],
        }),
      )
      .then(cmsRecord),
    // Keep navigation and the sitemap available before import or on a failed settings read.
    client
      .request(readSingleton("website_settings", { fields: settingsFields }))
      .then((value) => cmsSettings.nullable().catch(null).parse(value))
      .catch(() => null),
  ]);

  return parseCms(
    SiteLayoutSchema,
    {
      pages: pages.map((p) => pick(p, pageFields)),
      websiteSettings,
      navigationConfig: pick(navigationConfig, ["header_items", "footer_columns"]),
    },
    event,
  );
});

export default defineEventHandler(async (event) => {
  const result = await readPublished(event);
  setResponseHeader(event, "Cache-Control", "public, max-age=300");
  return result;
});
