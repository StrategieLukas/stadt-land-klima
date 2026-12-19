import { polarRingLayout } from "../../../../frontend/utils/polarRing.ts";

type ReportInput = {
  id: string;
  title: string;
  report_title: string | null;
  report_sort: number | null;
  score: number;
  icon: Buffer | null;
  icon_dark: Buffer | null;
};

// The browser uses transparent artwork as an alpha mask. Colour its painted
// paths for print, retaining unpainted backgrounds and the regular table icon.
function printOutline(artwork: Buffer) {
  return artwork
    .toString("utf8")
    .replace(/((?:fill|stroke)\s*[:=]\s*["']?)(?:#[\da-f]{3,8}|currentColor|white|black)(?=[\s;"'}])/gi, "$1#101820");
}

export function reportSectors(sectors: ReportInput[]) {
  // Estimate the wrap in 12-unit Roboto Condensed. Typst measures each line
  // with the bundled font to enforce the curved slot's actual width.
  const layout = polarRingLayout(
    sectors.map(({ title, icon_dark, icon }) => ({
      label: title,
      mask: icon_dark ? "outline" : undefined,
      image: icon ? "regular" : undefined,
    })),
    (text) => Array.from(text).length * 5,
  );
  return sectors.map(({ id, title, report_title, report_sort, score, icon, icon_dark }, index) => ({
    id,
    title,
    report_title: report_title || title,
    report_sort,
    share: null as number | null,
    description: "",
    score: Number.isFinite(score) ? Math.min(100, Math.max(0, score)) : 0,
    icon: icon ? Array.from(icon) : null,
    outline: icon_dark ? printOutline(icon_dark) : null,
    ring: layout[index]!,
  }));
}
