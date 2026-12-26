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

const detailTilePath =
  /^\/api\/stadtlandzahl\/api\/collections\/(?:cycleway-infrastructure|public-transport-scores)\/maps\/[\w-]+\/tiles\/\d+\/\d+\/\d+\.pbf\?/;
const protocol = "slz-detail://";

export function detailTileRequest(url: string): string {
  return detailTilePath.test(url) ? protocol + url : url;
}

// Keep the original worker request pending while the API prepares the spatial index.
// Reloading the source after a 503 can leave MapLibre waiting on an already failed tile.
export async function loadDetailTile({ url }: { url: string }, controller: AbortController) {
  const path = url.slice(protocol.length);
  if (!url.startsWith(protocol) || !detailTilePath.test(path)) throw new Error("Invalid detail tile URL");
  // Allow the 30s cold-index request and a warm retry, but bound the
  // whole sequence so repeated gateway timeouts surface the retry control.
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(40_000)]);
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    const response = await fetch(path, { signal, credentials: "same-origin", redirect: "error" });
    if (response.ok) return { data: await response.arrayBuffer() };
    await response.body?.cancel();
    if (attempt >= 3 || ![502, 503, 504].includes(response.status))
      throw Object.assign(new Error("Detail tile unavailable"), { status: response.status });
    await new Promise<void>((resolve, reject) => {
      signal.throwIfAborted();
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", cancel);
        resolve();
      }, 2000);
      function cancel() {
        clearTimeout(timer);
        // Viewport cancellation is silent. The deadline must surface the retry UI.
        reject(
          signal.reason instanceof DOMException
            ? signal.reason
            : new DOMException("Tile request cancelled", "AbortError"),
        );
      }
      signal.addEventListener("abort", cancel, { once: true });
    });
  }
}
