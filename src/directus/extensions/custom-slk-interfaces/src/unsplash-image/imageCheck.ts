/** Matches the pinned Directus raster transform limit. Original-only vector artwork is exempt. */
export function imageIssue(type: string, width?: number | null, height?: number | null) {
  if (type === "image/svg+xml") return null;
  if (!type.startsWith("image/") || !width || !height || width < 1 || height < 1)
    return "directus.interfaces.unsplash_image.unreadable";
  return Math.max(width, height) > 6000 ? "directus.interfaces.unsplash_image.oversized" : null;
}

export async function inspectImage(file: File) {
  if (file.type === "image/svg+xml") return null;
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return imageIssue(file.type, image.naturalWidth, image.naturalHeight);
  } catch {
    return "directus.interfaces.unsplash_image.unreadable";
  } finally {
    URL.revokeObjectURL(url);
  }
}
