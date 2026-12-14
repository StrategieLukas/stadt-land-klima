import { readItems } from "@directus/sdk";
import { z } from "zod";
import { SectorSchema } from "~/shared/contracts/sectors";
import { cmsRows } from "./cmsValue";
import type { createDirectusServerClient } from "./directusServerClient";
import { parseCms } from "./parseCms";

const fields = Object.keys(SectorSchema.shape);
export const publicSectorRelationFields = fields.map((field) => `sector_id.${field}`);

export function projectMeasureSector({ sector_id, ...row }: Record<string, unknown>) {
  const sectorDetails = SectorSchema.safeParse(sector_id);
  return {
    ...row,
    sector: sectorDetails.success ? sectorDetails.data.slug : null,
    sectorDetails: sectorDetails.success ? sectorDetails.data : null,
  };
}

export async function readMeasureSectors(client: ReturnType<typeof createDirectusServerClient>) {
  const rows = await client.request(readItems("sectors", { fields, sort: ["sort", "slug"], limit: 501 })).then(cmsRows);
  return parseCms(z.array(SectorSchema).max(500), rows);
}
