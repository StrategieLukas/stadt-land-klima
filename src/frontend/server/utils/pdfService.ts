import { createError, setResponseHeader, type H3Event } from "h3";
import { useRuntimeConfig } from "#imports";
import { pdfResponseDisposition } from "./pdfResponse";

/** Only validated path segments and server-selected inputs reach the private PDF service. */
export async function proxyPdf(event: H3Event, path: string, body: Record<string, unknown>) {
  const config = useRuntimeConfig();
  const directusUrl = config.directusServerUrl || "http://directus:8055";
  const token = config.directusFrontendServerToken as string | undefined;

  if (!token) {
    throw createError({ statusCode: 500, statusMessage: "Server token not configured" });
  }

  setResponseHeader(event, "Cache-Control", "private, no-store");
  const response = await fetch(`${directusUrl}/pdf-service/${path}`, {
    method: "POST",
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  }).catch(() => {
    throw createError({ statusCode: 502, statusMessage: "PDF service unavailable" });
  });

  if (!response.ok) {
    await response.body?.cancel();
    // Authentication is between the servers. The visitor cannot fix a service credential.
    const statusCode = [401, 403].includes(response.status) ? 502 : response.status;
    throw createError({ statusCode, statusMessage: statusCode === 404 ? "PDF not found" : "PDF generation failed" });
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.subarray(0, 5).equals(Buffer.from("%PDF-"))) {
    throw createError({ statusCode: 502, statusMessage: "Invalid PDF response" });
  }

  setResponseHeader(event, "Content-Type", "application/pdf");
  setResponseHeader(event, "Content-Disposition", pdfResponseDisposition(response.headers.get("Content-Disposition")));
  setResponseHeader(event, "Content-Length", buffer.length);
  return buffer;
}
