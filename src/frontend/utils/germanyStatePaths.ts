import { BoundaryGeometrySchema } from "~/shared/contracts/geometry";
import stateBordersData from "~/assets/germany-state-borders.json";

const LON_MIN = 5.87;
const LON_MAX = 15.04;
const LAT_MAX = 55.06;
const LAT_MIN = 47.27;
// Aspect-corrected viewBox: Germany is ~9.17° lon × 7.79° lat.
// Applying cos(51.2°) ≈ 0.628 lon-scale: effective width = 9.17 × 0.628 ÷ 7.79 × 100 ≈ 74
export const GERMANY_MAP_WIDTH = 74;
export const GERMANY_MAP_HEIGHT = 100;

/** Projects WGS84 coordinates into the small Germany outline coordinate space. */
export function projectGermany(lon: number, lat: number): [number, number] {
  return [
    ((lon - LON_MIN) / (LON_MAX - LON_MIN)) * GERMANY_MAP_WIDTH,
    ((LAT_MAX - lat) / (LAT_MAX - LAT_MIN)) * GERMANY_MAP_HEIGHT,
  ];
}

function ringToPath(ring: number[][]) {
  if (ring.length < 3) return "";
  const MIN_DIST = 0.4; // skip sub-pixel points for a tiny map
  let d = "";
  let px: number | null = null,
    py: number | null = null;
  for (const coord of ring) {
    const [x, y] = projectGermany(coord[0]!, coord[1]!);
    if (px === null || py === null) {
      d += `M${x.toFixed(1)},${y.toFixed(1)}`;
      px = x;
      py = y;
    } else if (Math.hypot(x - px, y - py) >= MIN_DIST) {
      d += `L${x.toFixed(1)},${y.toFixed(1)}`;
      px = x;
      py = y;
    }
  }
  return d ? d + "Z" : "";
}

/** Simplified state outlines, computed once from the static GeoJSON. */
export const germanyStatePaths: readonly string[] = stateBordersData.features
  .map((f) => {
    const geom = BoundaryGeometrySchema.parse(f.geometry);
    if (geom.type === "Polygon") return geom.coordinates.map(ringToPath).filter(Boolean).join("");
    return geom.coordinates
      .flatMap((p) => p.map(ringToPath))
      .filter(Boolean)
      .join("");
  })
  .filter(Boolean);
