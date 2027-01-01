import sharp from "sharp";
import { screenshotMaxLength } from "../../shared/contracts/submissions.ts";

/** Decode only bounded JPEGs and persist pixels without original metadata or trailing data. */
export async function normalizeFeedbackScreenshot(encoded: string): Promise<string | null> {
  if (!encoded.startsWith("/9j/") || encoded.length > screenshotMaxLength) return null;
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.toString("base64") !== encoded) return null;
  try {
    const input = sharp(bytes, { limitInputPixels: 1600 * 1600, failOn: "warning" });
    const { format, width, height } = await input.metadata();
    if (format !== "jpeg" || width > 1600 || height > 1600) return null;
    const result = await input.jpeg({ quality: 85 }).toBuffer();
    return result.toString("base64");
  } catch {
    return null;
  }
}
