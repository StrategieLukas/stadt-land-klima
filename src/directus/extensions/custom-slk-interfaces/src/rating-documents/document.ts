export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;
export const MAX_DOCUMENTS = 5;
export type Citation = { title: string; document_date: string | null; locator: string | null };
export type DocumentInfo = Citation & { id: string; created_at: string };

export function citationText(row: Citation) {
  return [row.title, row.document_date?.slice(0, 10), row.locator].filter(Boolean).join(", ");
}
