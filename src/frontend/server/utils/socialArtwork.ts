import type { ResvgRenderOptions } from "@resvg/resvg-js";
import { textMeasure, wrapShareText, xml } from "./shareText";
import { sectorPreviewSvg, type PreviewSector } from "./sectorPreview";

export type Card = {
  title: string;
  section: string;
  caption?: string | undefined;
  photo?: string | undefined;
  assessment?: { percent: string; catalog: string; sectors: PreviewSector[] };
};
export type Artwork = { logo: string; flower: string; wahlcheck: string; font: ResvgRenderOptions };

const palette = {
  lime: ["#AFCA0B", "#F3F7DA"],
  blue: ["#16BAE7", "#E6F1F5"],
  orange: ["#F39200", "#FEF5E7"],
  green: ["#339737", "#EBF5EB"],
  gray: ["#505050", "#EEEEEE"],
} as const;
const themes: Record<string, keyof typeof palette> = {
  municipalities: "lime",
  map: "lime",
  measures: "gray",
  data: "orange",
  regions: "orange",
  stats: "orange",
  contact: "blue",
  tools: "blue",
  jobs: "orange",
  "job-market": "orange",
  praktikum: "orange",
  werkstudis: "orange",
  abschlussarbeiten: "orange",
  events: "orange",
  news: "green",
  projects: "blue",
  tour: "blue",
  register_localteam: "green",
  ehrenamt: "green",
  organisation: "green",
  spenden: "green",
};

// Bold, simple line drawings stay legible in small messenger thumbnails.
const symbols = {
  chart: '<path d="M15 82H85M24 70V50H37V70ZM45 70V30H58V70ZM66 70V15H79V70Z"/>',
  pin: '<path d="M50 86Q20 51 20 38A30 30 0 1 1 80 38Q80 51 50 86Z"/><circle cx="50" cy="38" r="11"/>',
  calendar:
    '<rect x="14" y="21" width="72" height="63" rx="6"/><path d="M14 39H86M31 13V28M69 13V28M35 60L45 70L66 50"/>',
  jobs: '<rect x="12" y="30" width="76" height="52" rx="6"/><path d="M34 30V17H66V30M12 48Q50 68 88 48M50 53V64"/>',
  mail: '<rect x="10" y="21" width="80" height="58" rx="6"/><path d="M12 25L50 56L88 25M12 75L39 49M88 75L61 49"/>',
  heart: '<path d="M50 83L18 51C-6 21 29 0 50 27C71 0 106 21 82 51Z"/>',
  leaf: '<path d="M26 74C5 23 55 27 84 11C82 55 76 86 26 74ZM14 86L62 40M44 57V41M44 57H60"/>',
  paper: '<rect x="19" y="10" width="62" height="80" rx="3"/><path d="M32 29H68M32 44H68M32 59H68M32 74H52"/>',
};
const motifs: Record<string, keyof typeof symbols> = {
  stats: "chart",
  data: "chart",
  municipalities: "chart",
  ki: "chart",
  map: "pin",
  regions: "pin",
  tour: "pin",
  projects: "leaf",
  measures: "leaf",
  events: "calendar",
  news: "paper",
  jobs: "jobs",
  "job-market": "jobs",
  praktikum: "jobs",
  werkstudis: "jobs",
  abschlussarbeiten: "paper",
  contact: "mail",
  register_localteam: "heart",
  spenden: "heart",
  ehrenamt: "heart",
};
function image(data: string, x: number, y: number, width: number, height: number) {
  return `<image href="${data}" x="${x}" y="${y}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid meet"/>`;
}

export function socialSvg(card: Card, art: Artwork) {
  const measure = textMeasure(art.font);
  const { section, assessment } = card;
  const theme = themes[section] ?? "lime";
  const [accent, tint] = palette[theme];
  const width = 528;
  const nodes = [`<rect width="1200" height="630" fill="white"/>`];
  if (assessment?.sectors.length) {
    if (card.photo) {
      // Keep the photo visible around the chart, with solid contrast behind the type and wedges.
      nodes.push(
        image(card.photo, 0, 0, 1200, 630),
        '<defs><linearGradient id="wash"><stop stop-color="white"/><stop offset=".42" stop-color="white" stop-opacity=".80"/><stop offset=".72" stop-color="white" stop-opacity=".06"/></linearGradient></defs>',
        '<rect width="1200" height="630" fill="url(#wash)"/><circle cx="885" cy="315" r="272" fill="white"/>',
      );
    }
    nodes.push(sectorPreviewSvg(assessment.sectors, (s) => measure(s, 120) / 10));
  } else if (card.photo) {
    nodes.push(
      `<rect x="632" y="64" width="520" height="518" fill="${accent}"/>`,
      `<rect x="616" y="48" width="518" height="518" fill="${tint}"/>`,
      image(card.photo, 616, 48, 518, 518),
    );
  } else {
    const symbol = motifs[section];
    nodes.push(`<rect x="600" y="0" width="600" height="630" fill="${tint}"/>`);
    if (section === "elections") nodes.push(image(art.wahlcheck, 667, 100, 468, 430));
    else if (symbol)
      nodes.push(
        `<circle cx="895" cy="315" r="197" fill="${accent}"/><g transform="translate(745 165) scale(3)" fill="white" stroke="#222" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">${symbols[symbol]}</g>`,
      );
    else nodes.push(image(art.flower, 683, 94, 442, 442));
  }
  nodes.push(image(art.logo, 56, 48, 266, 94));
  const label = (text: string, y: number, size: number, color = "#505050") => {
    const line = wrapShareText(text, width, 1, (s) => measure(s, size, "Inter"))[0] ?? "";
    nodes.push(`<text x="56" y="${y}" fill="${color}" font-family="Inter" font-size="${size}">${xml(line)}</text>`);
  };
  const lineLimit = assessment ? 2 : 4;
  let size = assessment ? 74 : 82;
  const wrap = () => wrapShareText(card.title, width, lineLimit, (s) => measure(s, size, "Roboto Condensed", 700));
  // Fit compounds before accepting a mid-word break. This also keeps single-letter
  // remainders off a line of their own at thumbnail size.
  const words = card.title.split(/\s+/);
  while (size > 46 && words.some((word) => measure(word, size, "Roboto Condensed", 700) > width)) size -= 4;
  let lines = wrap();
  while (size > 46 && (lines.at(-1)?.endsWith("…") || lines.length * size > 248)) {
    size -= 4;
    lines = wrap();
  }
  // Balance short headlines without adding lines or breaking words.
  if (lines.length > 1 && !lines.at(-1)?.endsWith("…")) {
    const lineWidth = (s: string) => measure(s, size, "Roboto Condensed", 700);
    const target = Math.max(width * 0.8, ...words.map(lineWidth));
    const balanced = wrapShareText(card.title, target, lineLimit, lineWidth);
    if (balanced.length === lines.length && !balanced.at(-1)?.endsWith("…")) lines = balanced;
  }
  const height = size * 1.1;
  const blockHeight = lines.length * height;
  const top = assessment ? 250 + (160 - blockHeight) / 2 : (card.caption ? 384 : 328) - blockHeight / 2;
  if (card.caption) {
    let labelSize = 42;
    const labelWidth = (text: string) => measure(text, labelSize, "Roboto Condensed", 700);
    while (labelSize > 32 && labelWidth(card.caption) > width - 32) labelSize -= 2;
    const topic = wrapShareText(card.caption, width - 32, 1, labelWidth)[0] ?? "";
    const ink = theme === "gray" || theme === "green" ? "#ffffff" : "#181818";
    nodes.push(
      `<rect x="56" y="${top - 77}" width="${labelWidth(topic) + 32}" height="60" fill="${accent}"/>`,
      `<text x="72" y="${top - 47 + labelSize * 0.34}" fill="${ink}" font-family="Roboto Condensed" font-weight="700" font-size="${labelSize}">${xml(topic)}</text>`,
    );
  }
  lines.forEach((line, i) =>
    nodes.push(
      `<text x="54" y="${top + size * 0.87 + i * height}" font-size="${size}" font-family="Roboto Condensed" font-weight="700" fill="#181818">${xml(line)}</text>`,
    ),
  );
  if (assessment) {
    const percent = assessment.percent;
    const box = Math.min(width, measure(percent, 82, "Roboto Condensed", 700) + 48);
    nodes.push(
      `<rect x="56" y="412" width="${box}" height="105" fill="${accent}"/><text x="78" y="492" font-size="82" font-family="Roboto Condensed" font-weight="700" fill="#181818">${xml(percent)}</text>`,
    );
    label(assessment.catalog, 573, 30);
  } else {
    nodes.push(`<rect x="56" y="540" width="87" height="10" fill="${accent}"/>`);
    label("stadt-land-klima.de", 584, 25);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">${nodes.join("")}</svg>`;
}
