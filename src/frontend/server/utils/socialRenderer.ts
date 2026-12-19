import { createHash } from "node:crypto";
import { renderAsync } from "@resvg/resvg-js";
import { getHeader, setResponseHeader, setResponseStatus, type H3Event } from "h3";
import { createShareImageCache } from "./jobShareImageCache";
import { shareFont, shareRaster } from "./jobShareAssets";
import { socialSvg, type Card } from "./socialArtwork";
import type { MeasureSector } from "../../shared/contracts/sectors";

const cache = createShareImageCache();
async function brand(name: string) {
  const logo = await useStorage("assets:share-brand").getItemRaw<Buffer>(name + ".svg");
  if (!logo) throw new Error("Missing social artwork");
  return "data:image/svg+xml;base64," + logo.toString("base64");
}

export async function municipalityBackground(id: string | null | undefined) {
  const background = await shareRaster(id ?? undefined, "background");
  return background ? "data:image/png;base64," + background.toString("base64") : undefined;
}

export async function sectorArtwork(sector: MeasureSector) {
  const id = sector.icon_dark || sector.icon;
  if (!id) return;
  const png = await shareRaster(id, sector.icon_dark ? "outline" : "icon");
  if (png) {
    return "data:image/png;base64," + png.toString("base64");
  }
  // Directus can return the original SVG when a raster transformation is unavailable.
  // Only embed trusted, bundled SVGs. Never insert remote SVG markup.
  const svg = await useStorage("assets:sector-art").getItemRaw<Buffer>(`icon_category_${sector.slug}-dark.svg`);
  if (!svg) return;
  return (
    "data:image/svg+xml;base64," +
    Buffer.from(svg.toString("utf8").replace(/#fff(?:fff)?\b/gi, "#222")).toString("base64")
  );
}

async function assets() {
  const [logo, flower, wahlcheck, ...fontFiles] = await Promise.all([
    brand("Stadt-Land-Klima-Logo"),
    brand("Stadt-Land-Klima-Blume"),
    brand("Klima-Wahlcheck-Logo"),
    shareFont("RobotoCondensed-Regular"),
    shareFont("RobotoCondensed-Bold"),
    shareFont("Inter-Regular"),
  ]);
  return {
    logo,
    flower,
    wahlcheck,
    font: { font: { loadSystemFonts: false, fontFiles, defaultFontFamily: "Roboto Condensed" } },
  };
}

export async function sendSocialImage(event: H3Event, card: Card) {
  const key = createHash("sha256").update(JSON.stringify(card)).digest("hex");
  const png = await cache(key, async () => {
    const art = await assets();
    return (await renderAsync(socialSvg(card, art), art.font)).asPng();
  });
  const etag = '"' + createHash("sha256").update(png).digest("hex") + '"';
  setResponseHeader(event, "Content-Type", "image/png");
  setResponseHeader(event, "X-Content-Type-Options", "nosniff");
  setResponseHeader(event, "Cache-Control", "public, max-age=60, must-revalidate");
  setResponseHeader(event, "ETag", etag);
  if (getHeader(event, "if-none-match") === etag) {
    setResponseStatus(event, 304);
    return null;
  }
  return png;
}
