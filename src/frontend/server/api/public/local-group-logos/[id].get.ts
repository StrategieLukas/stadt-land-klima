import { readItems } from "@directus/sdk";
import { z } from "zod";
import { LocalGroupLogoSchema } from "~/shared/contracts/localGroups";
import { cmsRows } from "~/server/utils/cmsValue";

const LogoRow = z.object({ group_id: z.object({ logo: LocalGroupLogoSchema }) });
const maximumLogoBytes = 512 * 1024;

export default defineEventHandler(async (event) => {
  const id = z.uuid().safeParse(getRouterParam(event, "id"));
  if (!id.success || Object.keys(getQuery(event)).length) {
    throw createError({ statusCode: 404, statusMessage: "Logo not found" });
  }
  if (!(await rateLimit(event, "local-group-logo"))) {
    throw createError({ statusCode: 429, statusMessage: "Too many requests" });
  }

  const client = createDirectusServerClient(event);
  const rows = cmsRows(
    await client.request(
      readItems("local_group_areas", {
        filter: {
          group_id: {
            status: { _eq: "published" },
            logo: { id: { _eq: id.data }, folder: { name: { _eq: "local_group_logos" } } },
          },
        },
        fields: ["group_id.logo.id", "group_id.logo.type"],
        limit: 1,
      }),
    ),
  );
  const row = LogoRow.safeParse(rows[0]);
  if (!row.success) throw createError({ statusCode: 404, statusMessage: "Logo not found" });
  const { type } = row.data.group_id.logo;
  const config = useRuntimeConfig(event);
  const url = new URL(config.directusServerUrl);
  url.pathname = `${url.pathname.replace(/\/$/, "")}/assets/${id.data}`;
  url.search = type === "image/svg+xml" ? "" : "?width=144&height=144&fit=inside";
  const failed = () => createError({ statusCode: 502, statusMessage: "Logo unavailable" });
  try {
    const upstream = await fetch(url, {
      headers: { Authorization: `Bearer ${config.directusFrontendServerToken}` },
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    });
    const outputType = LocalGroupLogoSchema.shape.type.safeParse(upstream.headers.get("content-type")?.split(";")[0]);
    if (!upstream.ok || !outputType.success || !upstream.body) {
      await upstream.body?.cancel();
      throw failed();
    }
    const reader = upstream.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maximumLogoBytes) {
          await reader.cancel();
          throw failed();
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    return new Response(Buffer.concat(chunks), {
      headers: {
        "Content-Type": outputType.data,
        "Cache-Control": "public, max-age=60",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    throw failed();
  }
});
