import type { Request, Response, Router } from "express";

export default {
  id: "local-group-areas",
  handler(router: Router, { env }: { env: Record<string, string | undefined> }) {
    router.get("/", async (req: Request & { accountability?: { admin?: boolean } }, res: Response) => {
      if (!req.accountability?.admin) return res.sendStatus(403);
      const term = typeof req.query.term === "string" ? req.query.term.trim() : "";
      if (term.length < 2 || term.length > 100) return res.sendStatus(400);
      try {
        const url = new URL("/api/area-search", env.DATA_PAGE_CATALOG_BASE_URL || "http://frontend:3000");
        url.searchParams.set("term", term);
        url.searchParams.set("mode", "local-group-picker");
        const response = await fetch(url, { signal: AbortSignal.timeout(3000), redirect: "error" });
        if (!response.ok) return res.sendStatus(response.status === 429 ? 429 : 502);
        const body: unknown = await response.json();
        if (!Array.isArray(body)) return res.sendStatus(502);
        const rows = body.flatMap((row: Record<string, unknown> | null) => {
          if (!row || typeof row.ars !== "string" || !/^(0[1-9]|1[0-6])\d{10}$/.test(row.ars)) return [];
          if (typeof row.name !== "string" || typeof row.prefix !== "string") return [];
          return [{ ars: row.ars, name: row.name, prefix: row.prefix }];
        });
        return res.json(rows.slice(0, 15));
      } catch {
        return res.sendStatus(502);
      }
    });
  },
};
