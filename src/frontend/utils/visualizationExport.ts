import slkLogoUrl from "~/assets/images/Stadt-Land-Klima-Logo.svg";
import { COLLECTION_CHART_FONT } from "./collectionChartTheme";

export async function frameVisualizationExport(
  source: HTMLCanvasElement,
  { headline, subtitle, footer }: { headline: string; subtitle: string; footer: readonly string[] },
) {
  const scale = 2;
  const footerFontPx = 9 * scale;
  const footerLineHeight = 14 * scale;
  const maxFooterChars = Math.max(40, Math.floor((source.width - 24 * scale) / (4.8 * scale)));
  const lines = footer.flatMap((line) => wrapText(line, maxFooterChars));
  const titleLines = wrapText(headline, Math.max(28, Math.floor((source.width - 140 * scale) / (8 * scale))));
  const subtitleLines = subtitle
    ? wrapText(subtitle, Math.max(34, Math.floor((source.width - 24 * scale) / (6 * scale))))
    : [];
  const headerHeight = 28 * scale + titleLines.length * 24 * scale + subtitleLines.length * 17 * scale;
  const footerHeight = lines.length ? 18 * scale + lines.length * footerLineHeight : 0;
  const canvas = document.createElement("canvas");
  canvas.width = source.width;
  canvas.height = headerHeight + source.height + footerHeight;

  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas rendering is unavailable");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await drawHeader(ctx, canvas.width, headerHeight, scale, titleLines, subtitleLines);
  ctx.drawImage(source, 0, headerHeight);

  if (lines.length) {
    const footerTop = headerHeight + source.height;
    const top = footerTop + 14 * scale;
    ctx.strokeStyle = "#e5e7eb";
    ctx.lineWidth = scale;
    ctx.beginPath();
    ctx.moveTo(12 * scale, footerTop + 0.5 * scale);
    ctx.lineTo(canvas.width - 12 * scale, footerTop + 0.5 * scale);
    ctx.stroke();

    ctx.fillStyle = "#6b7280";
    ctx.font = `${footerFontPx}px ${COLLECTION_CHART_FONT}`;
    lines.forEach((line, index) => {
      ctx.fillText(line, 12 * scale, top + index * footerLineHeight);
    });
  }

  return canvas;
}

async function drawHeader(
  ctx: CanvasRenderingContext2D,
  width: number,
  headerHeight: number,
  scale: number,
  titleLines: string[],
  subtitleLines: string[],
) {
  const logo = await loadExportImage(slkLogoUrl).catch(() => null);
  if (logo) {
    const logoWidth = 112 * scale;
    const logoHeight = Math.min(34 * scale, (logo.height / logo.width) * logoWidth);
    ctx.drawImage(logo, width - logoWidth - 12 * scale, 12 * scale, logoWidth, logoHeight);
  } else {
    ctx.fillStyle = "#006e94";
    ctx.font = `700 ${14 * scale}px ${COLLECTION_CHART_FONT}`;
    ctx.fillText("Stadt.Land.Klima", width - 128 * scale, 28 * scale);
  }

  ctx.fillStyle = "#111827";
  ctx.font = `700 ${18 * scale}px ${COLLECTION_CHART_FONT}`;
  titleLines.forEach((line, index) => {
    ctx.fillText(line, 12 * scale, 24 * scale + index * 24 * scale);
  });

  if (subtitleLines.length) {
    ctx.fillStyle = "#4b5563";
    ctx.font = `${11 * scale}px ${COLLECTION_CHART_FONT}`;
    const subtitleTop = 32 * scale + titleLines.length * 24 * scale;
    subtitleLines.forEach((line, index) => {
      ctx.fillText(line, 12 * scale, subtitleTop + index * 17 * scale);
    });
  }

  ctx.strokeStyle = "#e5e7eb";
  ctx.lineWidth = scale;
  ctx.beginPath();
  ctx.moveTo(12 * scale, headerHeight - 0.5 * scale);
  ctx.lineTo(width - 12 * scale, headerHeight - 0.5 * scale);
  ctx.stroke();
}

export function loadExportImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      resolve(image);
    };
    image.onerror = reject;
    image.src = src;
  });
}

function wrapText(text: string, maxChars: number) {
  if (!text || text.length <= maxChars) return [text];
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length <= maxChars) {
      current = next;
      continue;
    }
    if (current) lines.push(current);
    current = word;
  }

  if (current) lines.push(current);
  return lines;
}
