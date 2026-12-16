import { z } from "zod";

export const SectorSlugSchema = z
  .string()
  .max(100)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const UNASSIGNED_SECTOR = "unassigned";
const optionalText = z.string().nullish();
const order = z.number().int().nullish();
export const SectorSchema = z.object({
  id: z.uuid(),
  slug: SectorSlugSchema,
  title: z.string().min(1),
  title_en: optionalText,
  title_it: optionalText,
  description: optionalText,
  description_en: optionalText,
  description_it: optionalText,
  icon: z.uuid().nullish(),
  icon_dark: z.uuid().nullish(),
  color: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .nullish(),
  sort: order,
  catalog_sort: order,
});
export type MeasureSector = z.output<typeof SectorSchema>;

export function sectorTitle(sector: MeasureSector, locale: string) {
  if (locale.startsWith("en")) return sector.title_en || sector.title;
  if (locale.startsWith("it")) return sector.title_it || sector.title;
  return sector.title;
}

export function sectorDescription(sector: MeasureSector, locale: string) {
  if (locale.startsWith("en")) return sector.description_en || sector.description;
  if (locale.startsWith("it")) return sector.description_it || sector.description;
  return sector.description;
}

export function sectorsForMeasures<T extends Pick<MeasureSector, "id" | "slug" | "sort" | "catalog_sort">>(
  measures: readonly { sectorDetails?: T | null | undefined }[],
  order: "sort" | "catalog_sort" = "sort",
): T[] {
  const sectors = new Map<string, T>();
  for (const { sectorDetails } of measures) {
    if (sectorDetails) sectors.set(sectorDetails.id, sectorDetails);
  }
  return [...sectors.values()].sort(
    (a, b) => (a[order] ?? Infinity) - (b[order] ?? Infinity) || a.slug.localeCompare(b.slug),
  );
}
