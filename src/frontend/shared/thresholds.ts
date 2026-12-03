/** Score bands use >= lower bounds, or <= upper bounds for lower-is-better metrics. */
const keys = ["orange", "yellow", "lightgreen", "darkgreen"] as const;
export type ScoreClass = "red" | (typeof keys)[number];
export const SCORE_COLORS: Record<ScoreClass, string> = {
  red: "#E30613",
  orange: "#F36633",
  yellow: "#F7A600",
  lightgreen: "#8DC63F",
  darkgreen: "#1EA64A",
};
export function lowerIsBetter(thresholds: Record<string, number>) {
  const values = keys.flatMap((key) => (Number.isFinite(thresholds[key]) ? [thresholds[key]!] : []));
  return values.length > 1 && values[0]! > values[values.length - 1]!;
}
export function thresholdClass(value: number | null, thresholds: Record<string, number>): ScoreClass | null {
  if (value === null || !Number.isFinite(value)) return null;
  const available = keys.filter((key) => Number.isFinite(thresholds[key]));
  if (!available.length) return null;
  const descending = lowerIsBetter(thresholds);
  let result: ScoreClass = "red";
  for (const key of available) if (descending ? value <= thresholds[key]! : value >= thresholds[key]!) result = key;
  return result;
}
export function thresholdColor(value: number | null, thresholds: Record<string, number>, fallback = "#006e94") {
  const color = thresholdClass(value, thresholds);
  return color === null ? fallback : SCORE_COLORS[color];
}
export function thresholdZones(thresholds: Record<string, number>, maximum: number) {
  const breaks = keys
    .filter((key) => Number.isFinite(thresholds[key]))
    .map((key) => ({ value: thresholds[key]!, color: key }));
  breaks.sort((left, right) => left.value - right.value);
  if (!breaks.length) return [{ color: "red" as ScoreClass, width: 100 }];
  const descending = lowerIsBetter(thresholds);
  const edges = [0, ...breaks.map((point) => point.value), maximum];
  return edges.slice(0, -1).flatMap((start, index) => {
    const end = edges[index + 1]!;
    const color: ScoreClass = descending
      ? (breaks[index]?.color ?? "red")
      : index === 0
        ? "red"
        : breaks[index - 1]!.color;
    return end > start ? [{ color, width: ((end - start) / maximum) * 100 }] : [];
  });
}
