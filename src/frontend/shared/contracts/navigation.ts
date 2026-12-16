import { pageModes } from "../pageRouting";
import { z } from "zod";
import type { NavigationItem } from "~/types/components/navigation";

const footerText = z.string().trim().min(1).max(2048).nullable().catch(null);
export const WebsiteSettingsSchema = z.object({
  footer_address: footerText,
  footer_bank_details: footerText,
  footer_board: footerText,
  footer_board_en: footerText,
  footer_board_it: footerText,
  footer_copyright: footerText,
  footer_copyright_url: z
    .string()
    .trim()
    .max(2048)
    .regex(/^https:\/\//i)
    .refine((value) => {
      const url = URL.parse(value);
      return url && !url.username && !url.password;
    })
    .nullable()
    .catch(null),
  logo: z.uuid().nullable().catch(null),
  logo_dark: z.uuid().nullable().catch(null),
  header_color: z.enum(["neutral", "green", "blue", "orange"]).nullable().catch(null),
  footer_color: z.enum(["olive", "blue", "gray"]).nullable().catch(null),
});
export type WebsiteSettings = z.infer<typeof WebsiteSettingsSchema>;

const navigationColor = z
  .string()
  .regex(/^#[0-9a-f]{6}$/i)
  .nullish()
  .catch(null);
// Studio uses Material Symbols names. Preserve existing qualified Iconify IDs.
const navigationIcon = z
  .string()
  .max(100)
  .regex(/^(?:[a-z0-9-]+:[a-z0-9-]+|[a-z0-9]+(?:_[a-z0-9]+)*)$/)
  .transform((name) => (name.includes(":") ? name : `material-symbols:${name.replaceAll("_", "-")}`))
  .nullish()
  .catch(null);

export const NavigationItemSchema: z.ZodType<NavigationItem> = z.object({
  id: z.union([z.string(), z.number()]),
  label: z.string().nullish(),
  name: z.string().nullish(),
  title: z.string().nullish(),
  description: z.string().nullish(),
  dropdown_layout: z.enum(["preview", "cards", "list"]).optional(),
  translation_key: z.string().nullish(),
  link_type: z.enum(["page", "external", "none"]).optional(),
  page_slug: z.string().nullish(),
  slug: z.string().nullish(),
  external_url: z.string().nullish(),
  open_new_tab: z.boolean().optional(),
  image_id: z.string().nullish(),
  icon: navigationIcon,
  text_color: navigationColor,
  text_color_dark: navigationColor,
  links: z.lazy(() => z.array(NavigationItemSchema)).optional(),
  children: z.lazy(() => z.array(NavigationItemSchema)).nullish(),
});
export const SiteLayoutSchema = z.object({
  websiteSettings: WebsiteSettingsSchema.nullable().catch(null),
  pages: z.array(
    z.object({
      id: z.string(),
      slug: z.string(),
      name: z.string(),
      sort_order: z.number().nullable(),
      render_mode: z
        .enum(pageModes)
        .nullish()
        .transform((mode) => mode ?? "standard"),
      menus: z.array(z.string()).nullish(),
      icon_svg: z.string().nullish(),
    }),
  ),
  navigationConfig: z
    .object({
      header_items: z.array(NavigationItemSchema).nullish(),
      footer_columns: z.array(NavigationItemSchema).nullish(),
    })
    .nullable(),
});
