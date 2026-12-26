import { Resvg, type ResvgRenderOptions } from "@resvg/resvg-js";
export const xml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c] ?? c);
const graphemes = (value: string) =>
  Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(value), (part) => part.segment);

export type ShareTextBox = { text: string; x: number; y: number; width: number; height: number };

/** Wrap using the actual bundled font; no browser canvas or system fonts. */
export function wrapShareText(
  text: string,
  width: number,
  maxLines: number,
  measure: (text: string) => number,
): string[] {
  const lines: string[] = [];
  let line = "";
  const words = text.trim().split(/\s+/).filter(Boolean);
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (measure(candidate) <= width) {
      line = candidate;
      continue;
    }
    if (line) {
      lines.push(line);
      line = "";
    }
    if (measure(word) <= width) {
      line = word;
      continue;
    }
    for (const character of graphemes(word)) {
      if (line && measure(line + character) > width) {
        lines.push(line);
        line = "";
      }
      line += character;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const result = lines.slice(0, maxLines);
  let last = graphemes(result[maxLines - 1] ?? "");
  while (last.length && measure(last.join("") + "…") > width) last = last.slice(0, -1);
  result[maxLines - 1] = last.join("").trimEnd() + "…";
  return result;
}

export function textMeasure(font: ResvgRenderOptions) {
  const measured = new Map<string, number>();
  function measure(value: string, size: number, family = "Roboto Condensed", weight = 400) {
    const key = `${family}:${weight}:${size}:${value}`;
    const cached = measured.get(key);
    if (cached !== undefined) return cached;
    const bbox = new Resvg(
      `<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="300"><text x="2" y="${size + 2}" font-family="${family}" font-weight="${weight}" font-size="${size}">${xml(value)}</text></svg>`,
      font,
    ).innerBBox();
    const sizeValue = bbox ? bbox.width + Math.max(0, bbox.x - 2) + 4 : 0;
    measured.set(key, sizeValue);
    return sizeValue;
  }
  return measure;
}
