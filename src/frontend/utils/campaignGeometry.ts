import states from "~/assets/germany-states-lookup.json";
import borders from "~/assets/germany-state-borders.json";
import { projectGermany } from "~/utils/germanyStatePaths";
import { BoundaryGeometrySchema } from "~/shared/contracts/geometry";

// Use the same projection for the poster silhouette and the assessment points.
const cache = new Map<string, ReturnType<typeof geometry>>();
function geometry(region: string) {
  const name = states.find((state) => state.ars === region)?.name1;
  const feature = borders.features.find((item) => item.properties.NAME_1 === name);
  if (!feature) return;
  const boundary = BoundaryGeometrySchema.parse(feature.geometry);
  const rings = boundary.type === "Polygon" ? boundary.coordinates : boundary.coordinates.flat();
  const projected = rings.map((ring) => ring.map((point) => projectGermany(point[0], point[1])));
  const points = projected.flat();
  const xs = points.map((point) => point[0]),
    ys = points.map((point) => point[1]);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  const scale = 420 / Math.max(Math.max(...xs) - x, Math.max(...ys) - y);
  const dx = 250 - ((Math.max(...xs) + x) * scale) / 2,
    dy = 250 - ((Math.max(...ys) + y) * scale) / 2;
  const xy = ([u, v]: [number, number]) => ({ x: Math.round(u * scale + dx), y: Math.round(v * scale + dy) });
  const path = projected
    .map(
      (ring) =>
        "M" +
        ring
          .map((point) => {
            const p = xy(point);
            return `${p.x},${p.y}`;
          })
          .join("L") +
        "Z",
    )
    .join("");
  return { name, path, project: (point: [number, number]) => xy(projectGermany(...point)) };
}
export function campaignGeometry(region: string) {
  if (!cache.has(region)) {
    const shape = geometry(region);
    if (shape) cache.set(region, shape);
  }
  return cache.get(region);
}
