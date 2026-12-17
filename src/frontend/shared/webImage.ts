// Display URLs only. Download links continue to point at the stored file.
export function webImageUrl(
  asset: string,
  width: number | null,
  { height, fit = "cover", quality = 80 }: { height?: number | null; fit?: string; quality?: number } = {},
) {
  const params = new URLSearchParams();
  if (width) params.set("width", String(width));
  if (height) params.set("height", String(height));
  params.set("fit", fit);
  // The tour proxy permits dimensions and fit only. The editor accepts a
  // format and quality, but not the public endpoint's no-enlargement flag.
  if (!asset.startsWith("/api/tour-media/")) {
    params.set("format", "webp");
    params.set("quality", String(quality));
    if (!height && !asset.startsWith("/api/editor/cms/assets/")) params.set("withoutEnlargement", "true");
  }
  return `${asset}?${params}`;
}

export function cmsImageUrl(origin: string, id: string, width: number) {
  return webImageUrl(`${origin.replace(/\/$/, "")}/assets/${encodeURIComponent(id)}`, width);
}
