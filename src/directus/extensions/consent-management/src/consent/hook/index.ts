import type { RegisterFunctions, HookExtensionContext, Accountability } from "@directus/types";
import type { Request, Router } from "express";
import { assertAccess, AgreementRequired } from "../agreements.ts";
import { studioGate } from "./studio.ts";

export default ({ filter, init, embed }: RegisterFunctions, { database }: HookExtensionContext) => {
  embed("head", '<script src="../consent/studio.js"></script>');
  init("app.before", ({ app }) => {
    (app as Router).get("/consent/studio.js", (_req, res) => {
      res.setHeader("Cache-Control", "no-store");
      res.type("application/javascript").send("(" + studioGate.toString() + ")()");
    });
  });
  // Directus has verified the session at routes.before. This covers system,
  // GraphQL and custom endpoints as well as item routes. API caching is off.
  init("routes.before", ({ app }) => {
    (app as Router).use(
      async (req: Request & { accountability?: Accountability; token?: string | null }, res, next) => {
        const path = req.path.replace(/\/$/, "");
        if (
          (req.method === "GET" && ["/consent/review", "/consent/status"].includes(path)) ||
          (req.method === "POST" && ["/consent/accept", "/auth/login", "/auth/refresh", "/auth/logout"].includes(path))
        )
          return next();
        // The Studio bootstrap can check its session without requesting workspace
        // data or retrieving the legal texts a second time.
        const probe = req.method === "HEAD" && path === "/consent/status";
        if (probe) res.setHeader("Cache-Control", "private, no-store");
        try {
          // Authentication already validated the credential. Directus issues JWTs
          // for password logins, and opaque static tokens for automation.
          await assertAccess(database, req.accountability, req.token?.includes(".") === true);
        } catch (error) {
          res.setHeader("Cache-Control", "private, no-store");
          res.setHeader("X-SLK-Agreement", "required");
          if (probe) return res.sendStatus(204);
          const pending = error instanceof AgreementRequired;
          return res.status(pending ? 403 : 503).json({
            errors: [
              {
                message: "Agreement check required",
                extensions: { code: pending ? "CONSENT_NOT_ACCEPTED" : "CONSENT_CONFIGURATION_ERROR" },
              },
            ],
          });
        }
        if (probe) return res.sendStatus(204);
        return next();
      },
    );
  });

  for (const event of ["items.create", "items.update", "items.delete", "items.read"] as const) {
    filter(event, async (payload, meta, context) => {
      const { collection, keys } = meta as { collection: string; keys?: (string | number)[] };
      if (collection === "agreement_versions" && event !== "items.read") {
        const input = payload as Record<string, unknown>;
        const publish = input.isCurrentVersion === true || input.isCurrentVersion === "true";
        const retire = input.isCurrentVersion === false || input.isCurrentVersion === "false";
        if (event === "items.create") {
          if (publish) return { ...input, released_at: new Date().toISOString() };
          return payload;
        }

        const ids = event === "items.delete" ? (payload as (string | number)[]) : keys;
        if (!Array.isArray(ids) || !ids.length) return payload;
        if ((publish || retire) && ids.length !== 1)
          throw Object.assign(new Error("Bitte veröffentliche oder archiviere jeweils eine Vereinbarung."), {
            name: "DirectusError",
            code: "AGREEMENT_SINGLE_RELEASE",
            status: 409,
          });
        const database = context.database;
        const released = await database("agreement_versions")
          .whereIn("id", ids)
          .andWhere(function () {
            this.where("isCurrentVersion", true)
              .orWhereNotNull("released_at")
              .orWhereIn("id", database("user_consent").select("consent_target"));
          })
          .first("id");

        if (
          released &&
          (event === "items.delete" ||
            ["type", "version", "legal_text", "language", "released_at"].some((key) => Object.hasOwn(input, key)))
        ) {
          throw Object.assign(new Error("Veröffentlichte Vereinbarungen sind unveränderlich."), {
            name: "DirectusError",
            code: "AGREEMENT_IMMUTABLE",
            status: 409,
          });
        }
        if (publish && !released) return { ...input, released_at: new Date().toISOString() };
        if (retire && released) {
          const version = await database("agreement_versions").where({ id: ids[0] }).first("released_at");
          if (!version?.released_at) return { ...input, released_at: new Date().toISOString() };
        }
        return payload;
      }

      // Also enforce for event-emitting service calls outside HTTP (e.g. live reads).
      if (!collection.startsWith("directus_")) await assertAccess(context.database, context.accountability);
      return payload;
    });
  }
};
