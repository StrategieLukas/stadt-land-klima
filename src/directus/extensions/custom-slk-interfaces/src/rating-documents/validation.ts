import { z } from "zod";
import { MAX_DOCUMENT_BYTES } from "./document.ts";

const line = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .regex(/^[^\p{C}<>]+$/u);
const metadata = z.strictObject({ title: line, document_date: z.iso.date().nullable(), locator: line.nullable() });

export function readCitation(header: string | undefined) {
  if (!header || header.length > 4096) return null;
  try {
    const parsed = metadata.safeParse(JSON.parse(decodeURIComponent(header)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

// Check the container without parsing or rendering untrusted embedded objects.
// Documents always leave the server as private downloads.
export function isPdf(file: Buffer) {
  if (file.length > MAX_DOCUMENT_BYTES || file.length < 32) return false;
  if (!/^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/.test(file.subarray(0, 12).toString("latin1"))) return false;
  const trailer = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(file.subarray(-1024).toString("latin1"));
  if (!trailer) return false;
  const offset = Number(trailer[1]);
  if (!Number.isSafeInteger(offset) || offset < 8 || offset >= file.length) return false;
  // Classic cross-reference tables and compressed cross-reference streams.
  return /^(?:xref\s|\d+\s+\d+\s+obj\b)/.test(file.subarray(offset, offset + 48).toString("latin1"));
}
