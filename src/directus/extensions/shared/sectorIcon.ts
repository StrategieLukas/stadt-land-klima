import { open } from "node:fs/promises";
import { join } from "node:path";

const MAX_ICON_BYTES = 128 * 1024;
const svgRoot = /^\s*(?:<\?xml\s[^?]*\?>\s*)?<svg\b([^>]*)>/i;

function attribute(tag: string, name: string) {
  return new RegExp(`(?:^|\\s)${name}\\s*=\\s*(["'])(.*?)\\1`, "i").exec(tag)?.[2];
}

export function isSquareSectorSvg(svg: string): boolean {
  const root = svgRoot.exec(svg)?.[1];
  if (!root || attribute(root, "xmlns") !== "http://www.w3.org/2000/svg") return false;
  const viewBox = attribute(root, "viewBox")
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  const width = attribute(root, "width");
  const height = attribute(root, "height");
  if (width || height) {
    if (!width || !height || !/^\d+(?:\.\d+)?(?:px)?$/.test(width) || !/^\d+(?:\.\d+)?(?:px)?$/.test(height))
      return false;
    if (Number.parseFloat(width) !== Number.parseFloat(height) || Number.parseFloat(width) <= 0) return false;
  }
  if (
    viewBox &&
    (viewBox.length !== 4 || !viewBox.every(Number.isFinite) || viewBox[2] !== viewBox[3] || !(viewBox[2]! > 0))
  )
    return false;
  return (
    Boolean(viewBox || width) &&
    /<\/svg>\s*$/i.test(svg) &&
    !/<!|<\?(?!xml\s)|<(?:script|foreignObject|image|use|iframe|a|animate\w*|set)\b|\bon[a-z]+\s*=|\b(?:href|src)\s*=|@import|\burl\s*\(/i.test(
      svg,
    )
  );
}

type IconFile = { type: string | null; storage: string | null; filename_disk: string | null };

export async function readSectorIcon(file: IconFile | null | undefined, uploads: string): Promise<Buffer | null> {
  const filename = file?.filename_disk;
  if (file?.storage !== "local" || file.type !== "image/svg+xml" || !filename || !/^[\da-f-]{36}\.svg$/i.test(filename))
    return null;
  try {
    const handle = await open(join(uploads, filename), "r");
    try {
      const buffer = Buffer.alloc(MAX_ICON_BYTES + 1);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      if (bytesRead > MAX_ICON_BYTES) return null;
      const svg = buffer.subarray(0, bytesRead);
      return isSquareSectorSvg(svg.toString("utf8")) ? svg : null;
    } finally {
      await handle.close();
    }
  } catch {
    return null;
  }
}
