import { polarColor, polarRadius, polarScore } from "../../shared/polarScores";
import { polarRingLayout } from "../../utils/polarRing";
import { xml } from "./shareText";

export type PreviewSector = { label: string; score: number | null; icon?: string | undefined };

/** The same 320-unit ring and 58% opening as MunicipalityPolarChart. */
export function sectorPreviewSvg(sectors: PreviewSector[], measure: (text: string) => number) {
  const count = sectors.length;
  const slots = polarRingLayout(
    sectors.map((s) => ({ label: s.label, mask: s.icon })),
    measure,
  );
  const point = (i: number, r: number) => {
    const angle = (i * 2 * Math.PI) / count;
    return `${160 + Math.sin(angle) * r},${160 - Math.cos(angle) * r}`;
  };
  const wedges = sectors
    .map(({ score }, i) => {
      const value = polarScore(score);
      const r = 92.8 * polarRadius(value);
      if (!r) return "";
      if (count === 1) return `<circle cx="160" cy="160" r="${r}" fill="${polarColor(value)}"/>`;
      return `<path fill="${polarColor(value)}" d="M160,160 L${point(i, r)} A${r},${r} 0 0 1 ${point(i + 1, r)} Z"/>`;
    })
    .join("");
  const dividers =
    count < 2
      ? ""
      : sectors.map((_, i) => `<path d="M160,160 L${point(i, 92.8)}" stroke="#969696" stroke-width=".65"/>`).join("");
  const labels = slots
    .map((slot, i) => {
      const { icon, x, y, scale, lines, anchor, stepX } = slot;
      const artwork = sectors[i]?.icon;
      const picture = artwork
        ? `<image x="${icon.x}" y="${icon.y}" width="${icon.size}" height="${icon.size}" href="${artwork}"/>`
        : "";
      return (
        picture +
        lines
          .map(
            (line, n) =>
              `<text x="${x + n * (stepX ?? 0)}" y="${y + 15 * n * scale}" text-anchor="${anchor}" font-size="${12 * scale}">${xml(line)}</text>`,
          )
          .join("")
      );
    })
    .join("");
  return `<g transform="translate(618 48) scale(1.66875)" font-family="Roboto Condensed" fill="#222"><circle cx="160" cy="160" r="126.4" fill="none" stroke="#F0F0F0" stroke-width="67.2"/>${wedges}${dividers}${labels}</g>`;
}
