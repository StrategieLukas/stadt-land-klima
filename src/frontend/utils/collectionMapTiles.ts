import type { MapLibreRenderSpec, RenderElement } from "~/types/slz-api";

export function tileMapBounds(spec: MapLibreRenderSpec | null): [[number, number], [number, number]] | null {
  const bounds = spec?.bounds;
  if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite)) return null;
  const [west, south, east, north] = bounds as [number, number, number, number];
  if (west < -180 || east > 180 || south < -85.051129 || north > 85.051129 || west >= east || south >= north)
    return null;
  return [
    [west, south],
    [east, north],
  ];
}

export function preferredMapSpec(element: RenderElement): MapLibreRenderSpec | null {
  const tiled = element.maplibre_tile_spec;
  const source = tiled?.sources?.features;
  if (
    tiled?.renderer === "maplibre" &&
    tiled.version === 2 &&
    source?.type === "vector" &&
    Array.isArray(source.tiles) &&
    source.tiles.length > 0 &&
    source.tiles.every((tile) => typeof tile === "string") &&
    tileMapBounds(tiled)
  )
    return tiled;
  const fallback = element.maplibre_spec ?? element.maplibreSpec ?? null;
  return fallback?.renderer === "maplibre" && fallback.version === 1 ? fallback : null;
}
