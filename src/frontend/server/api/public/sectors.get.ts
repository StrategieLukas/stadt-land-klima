import { defineEventHandler, setResponseHeader } from "h3";
import { createDirectusServerClient } from "../../utils/directusServerClient";
import { readMeasureSectors } from "../../utils/measureSectors";

export default defineEventHandler(async (event) => {
  setResponseHeader(event, "Cache-Control", "public, max-age=60");
  return await readMeasureSectors(createDirectusServerClient(event));
});
