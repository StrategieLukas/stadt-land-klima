import sharp from "sharp";
import { mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Nitro production assets are Uint8Arrays, while development storage returns Buffers.
export async function shareBrand(name: "Stadt-Land-Klima-Logo" | "Stadt-Land-Klima-Blume" | "Klima-Wahlcheck-Logo") {
  const bytes = await useStorage("assets:share-brand").getItemRaw<Uint8Array>(name + ".svg");
  if (!bytes) throw new Error("Missing social artwork");
  return Buffer.from(bytes);
}

const files = new Map<string, Promise<string>>();
export function shareFont(name: "RobotoCondensed-Regular" | "RobotoCondensed-Bold" | "Inter-Regular") {
  const existing = files.get(name);
  if (existing) return existing;
  const pending = (async () => {
    const font = await useStorage("assets:server").getItemRaw<Buffer>(`fonts/${name}.ttf`);
    if (!font) throw new Error("Share image font unavailable");
    const file = join(await mkdtemp(join(tmpdir(), "slk-share-")), "font.ttf");
    await writeFile(file, font, { mode: 0o600 });
    return file;
  })().catch((error: unknown) => {
    files.delete(name);
    throw error;
  });
  files.set(name, pending);
  return pending;
}
export const jobShareFont = () => shareFont("RobotoCondensed-Regular");
export const jobShareLogo = (id: string | undefined) => shareRaster(id, "logo");

/** Only IDs resolved through a checked public record may reach the asset service. */
export async function shareRaster(
  id: string | undefined,
  kind: "logo" | "photo" | "icon" | "outline" | "background",
): Promise<Buffer | undefined> {
  const sizes = {
    logo: [240, 120],
    photo: [540, 540],
    icon: [144, 144],
    outline: [144, 144],
    background: [1200, 630],
  } as const;
  const [width, height] = sizes[kind];
  if (!id || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id)) return undefined;
  try {
    const config = useRuntimeConfig();
    const url = new URL(config.directusServerUrl);
    url.pathname = `${url.pathname.replace(/\/$/, "")}/assets/${id}`;
    url.search = new URLSearchParams({
      width: String(width),
      height: String(height),
      fit: kind === "background" ? "cover" : "inside",
      format: "png",
    }).toString();
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return undefined;
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${config.directusFrontendServerToken}` },
      redirect: "error",
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok || !response.headers.get("content-type")?.startsWith("image/png") || !response.body) {
      await response.body?.cancel();
      return undefined;
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.length;
        if (size > (kind === "background" ? 3072 : kind === "photo" ? 1536 : 512) * 1024) {
          await reader.cancel();
          return undefined;
        }
        chunks.push(part.value);
      }
    } finally {
      reader.releaseLock();
    }
    const png = Buffer.concat(chunks);
    if (
      png.length < 24 ||
      !png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
      png.readUInt32BE(16) > width ||
      png.readUInt32BE(20) > height ||
      !png.readUInt32BE(16) ||
      !png.readUInt32BE(20)
    )
      return undefined;
    if (kind === "logo") return png;
    const input = sharp(png, { limitInputPixels: width * height, failOn: "warning" });
    // Match the site's dark ink on the transparent outline mask.
    if (kind === "outline") input.linear([0, 0, 0, 1], [34, 34, 34, 0]);
    return await input.png().toBuffer();
  } catch {
    return undefined;
  }
}
