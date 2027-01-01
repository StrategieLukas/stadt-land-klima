import { coalescePublicRead } from "../../utils/coalescePublicRead";
import { cmsRows } from "~/server/utils/cmsValue";
import { queryText } from "~/server/utils/publicQuery";
import { SectorSlugSchema } from "~/shared/contracts/sectors";
import { projectMeasureSector } from "../../utils/measureSectors";
import { z } from "zod";
import { MeasureSchema } from "~/shared/contracts/municipality";

import { parseCms } from "~/server/utils/parseCms";
import { readItems } from "@directus/sdk";
import { createError, defineEventHandler, getQuery, setResponseHeader, type H3Event } from "h3";
import { createDirectusServerClient } from "../../utils/directusServerClient";
import { readPublicCatalogs, catalogForRequest, publicMeasureFields } from "../../utils/municipalityPageData";

const measureFields = [...publicMeasureFields, "choices_rating"];
const CatalogueEntry = MeasureSchema.extend({
  choices_rating: z.enum(["0", "1", "2", "3", "4", "5", "6", "7"]).nullish(),
});

async function readMeasures(event: H3Event, query: Record<string, unknown>) {
  const client = createDirectusServerClient(event);

  const catalogs = await readPublicCatalogs(event);
  const selectedCatalog = catalogForRequest(catalogs, query.v, false);

  const filter: Record<string, unknown> = {
    catalog_version: { _eq: selectedCatalog.id },
    status: { _eq: "published" },
  };
  const sector = SectorSlugSchema.safeParse(query.sector);
  if (sector.success) {
    filter.sector_id = { slug: { _eq: sector.data } };
  }
  const search = queryText(query.search, 200);
  if (search) {
    filter._or = [{ name: { _contains: search } }, { description: { _contains: search } }];
  }

  const limit = 501;

  const measures = await client
    .request(
      readItems("measures", {
        filter,
        fields: measureFields,
        sort: ["measure_id"],
        limit,
      }),
    )
    .then(cmsRows);

  if (measures.length > 500) throw createError({ statusCode: 502, statusMessage: "Measure limit exceeded" });
  return {
    measures: parseCms(z.array(CatalogueEntry), measures.map(projectMeasureSector), event, "measures"),
    catalogVersion: selectedCatalog,
  };
}

const readCurrent = coalescePublicRead((event) => readMeasures(event, {}));

export default defineEventHandler(async (event) => {
  const query = getQuery(event);
  const result =
    query.v === undefined && query.sector === undefined && query.search === undefined
      ? await readCurrent(event)
      : await readMeasures(event, query);
  setResponseHeader(event, "Cache-Control", "public, max-age=60");
  return result;
});
