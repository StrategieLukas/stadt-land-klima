import type { MapAssessment } from "./contracts/map";
import { isMunicipalityScoreComplete } from "./municipality-score-publishing";
import { pointLatLng } from "./tour";

type Point = [number, number];
type Pixel = { x: number; y: number };
export type MunicipalityMarker = {
  anchor: Point;
  pixel: Pixel;
  points: Point[];
  scores: MapAssessment[];
};

// Keep 44px targets apart, including the focus outline. Leaflet projects to
// world pixels at the current zoom, so panning never changes group membership.
const spacing = 48;

export function municipalityMarkers(
  scores: readonly MapAssessment[],
  includeUnfinished: boolean,
  project: (point: Point) => Pixel,
): MunicipalityMarker[] {
  const anchors = new Map<string, MunicipalityMarker>();
  // Stable, fixed anchors avoid both drifting clusters and long chains of neighbours.
  // At most one anchor fits per cell. Check adjacent cells across grid boundaries.
  for (const score of [...scores].sort((a, b) => a.municipality.slug.localeCompare(b.municipality.slug))) {
    if (includeUnfinished ? !(Number(score.percentage_rated) > 0) : !isMunicipalityScoreComplete(score)) continue;
    const point = pointLatLng(score.municipality.geolocation);
    if (!point) continue;

    const pixel = project(point);
    const column = Math.floor(pixel.x / spacing);
    const row = Math.floor(pixel.y / spacing);
    let group: MunicipalityMarker | undefined;
    let nearest = spacing;
    for (let x = column - 1; x <= column + 1; x++) {
      for (let y = row - 1; y <= row + 1; y++) {
        const candidate = anchors.get(`${x},${y}`);
        if (!candidate) continue;
        const distance = Math.max(Math.abs(pixel.x - candidate.pixel.x), Math.abs(pixel.y - candidate.pixel.y));
        if (distance < nearest) {
          group = candidate;
          nearest = distance;
        }
      }
    }
    if (!group) {
      group = { anchor: point, pixel, points: [], scores: [] };
      anchors.set(`${column},${row}`, group);
    }
    group.points.push(point);
    group.scores.push(score);
  }
  return [...anchors.values()];
}
