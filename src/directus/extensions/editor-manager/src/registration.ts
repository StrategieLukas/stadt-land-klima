import { municipalityKeys } from "../../../../frontend/shared/municipalityArs.ts";
import { randomBytes } from "node:crypto";
import type { Accountability, AbstractServiceOptions, EndpointExtensionContext } from "@directus/types";
import type { Request, Response, Router } from "express";
import { z } from "zod";
import { extensionError, extensionLog } from "../../shared/securityLogger.ts";
import {
  createLocalteamUser,
  DuplicateEmailError,
  emailAddress,
  phoneNumber,
  sendLocalteamInvitation,
} from "./invitations.ts";

const regionalKey = z.string().regex(/^(0[1-9]|1[0-6])\d{10}$/);
const Registration = z.strictObject({
  mode: z.enum(["create", "join"]),
  ars: regionalKey,
  keys: z.array(regionalKey).min(1).max(2).optional(),
  municipalityName: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^[^\r\n]+$/),
  legacyName: z.string().max(200).optional(),
  slug: z.string().max(200).optional(),
  population: z.number().int().min(0).max(2147483647).nullish(),
  state: z.string().max(100).nullish(),
  geolocation: z
    .object({
      type: z.literal("Point"),
      coordinates: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
    })
    .nullish(),
  firstName: z.string().trim().min(1).max(200),
  lastName: z.string().trim().min(1).max(200),
  email: emailAddress,
  phone: phoneNumber.optional(),
  notifyMembers: z.boolean().default(false),
});

type Municipality = { id: string; name: string; ars: string | null; localteam_id: string | null };
class TeamStateChanged extends Error {}

function html(value: string) {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character]!,
  );
}

export default {
  id: "localteam-registration",
  handler(router: Router, context: EndpointExtensionContext) {
    const { database, services, getSchema, logger, emitter } = context;
    router.post("/", async (req: Request & { accountability?: Accountability }, res: Response) => {
      res.setHeader("Cache-Control", "private, no-store");
      const actor = req.accountability;
      if (!actor?.user || !actor.admin) return res.status(403).json({ code: "FORBIDDEN" });
      const parsed = Registration.safeParse(req.body);
      if (!parsed.success || (parsed.data.keys && !parsed.data.keys.includes(parsed.data.ars)))
        return res.status(400).json({ code: "INVALID_REGISTRATION" });
      const {
        mode,
        ars,
        municipalityName,
        firstName,
        lastName,
        email,
        phone,
        notifyMembers,
        legacyName,
        slug,
        population,
        state,
        geolocation,
      } = parsed.data;

      try {
        const schema = await getSchema();
        const result = await database.transaction(async (knex) => {
          // Serialize both spellings even when no municipality row exists yet.
          const keys = parsed.data.keys ?? municipalityKeys(ars);
          await knex.raw("SELECT pg_advisory_xact_lock(hashtext(?), hashtext(?))", ["localteam-registration", keys[0]]);
          const options = { schema, knex, accountability: actor } satisfies AbstractServiceOptions;
          // Prefer the ARS. Older municipality records can have the official name but no ARS.
          const candidates = knex<Municipality>("municipalities")
            .select("id", "name", "ars", "localteam_id")
            .whereIn("ars", keys);
          if (legacyName) candidates.orWhere((query) => query.whereNull("ars").where({ name: legacyName }));
          const matches = await candidates.forUpdate();
          const linked = matches.filter((item) => item.localteam_id);
          if (linked.length > 1 || linked.length > 0 !== (mode === "join")) throw new TeamStateChanged();

          const userData = { email, first_name: firstName, last_name: lastName, ...(phone ? { phone } : {}) };
          const existing = linked[0];
          if (existing?.localteam_id) {
            const team = existing.localteam_id;
            const user = await createLocalteamUser(services, options, userData, team);
            await new services.ItemsService("editors", options).createOne(
              { user_id: user.id, localteam_id: team },
              { emitEvents: false },
            );
            await sendLocalteamInvitation(services, options, {
              email,
              url: user.inviteUrl(),
              municipalityName: existing.name,
            });
            return { userId: user.id, team, name: existing.name, newMunicipality: null };
          }

          const user = await createLocalteamUser(services, options, userData);
          const team = await new services.ItemsService("localteams", options).createOne(
            {
              name: `Stadt.Land.Klima! ${municipalityName}`,
              municipality_name: municipalityName,
              admin_id: user.id,
              status: "draft",
            },
            { emitEvents: false }, // This transaction provisions the municipality itself.
          );
          await new services.ItemsService("junction_directus_users_localteams", options).createOne(
            { directus_users_id: user.id, localteam_id: team },
            { emitEvents: false },
          );

          const municipalities = new services.ItemsService("municipalities", options);
          const newMunicipality = await municipalities.createOne(
            {
              localteam_id: team,
              ars,
              name: municipalityName,
              slug: slug || null,
              status: "draft",
              preview_token: randomBytes(24).toString("hex"),
              ...(population != null ? { population } : {}),
              ...(state ? { state } : {}),
              ...(geolocation ? { geolocation } : {}),
            },
            { emitEvents: false },
          );
          return { userId: user.id, team, name: municipalityName, newMunicipality };
        });

        if (result.newMunicipality) {
          emitter.emitAction(
            "localteam.registration.municipality",
            { key: result.newMunicipality },
            {
              schema,
              database,
              accountability: actor,
            },
          );
        }
        const mail = new services.MailService({ schema, accountability: actor });
        const sendNotice = async (send: () => Promise<unknown>, event: string) => {
          try {
            return Boolean(await send());
          } catch (error) {
            extensionError(logger, event, error);
            return false;
          }
        };
        const notice = sendNotice(
          () =>
            mail.send({
              to: "info@stadt-land-klima.de",
              subject:
                mode === "create"
                  ? `Neues Lokalteam registriert: ${result.name}`
                  : `Neuer Lokalteam-Beitritt: ${result.name}`,
              html: `<p>${html(firstName)} ${html(lastName)} (${html(email)}) hat sich für das Lokalteam ${html(result.name)} angemeldet.</p><p>ARS: ${ars}</p>`,
            }),
          "directus.localteam_registration.info_failed",
        );
        const members =
          mode === "join" &&
          notifyMembers &&
          sendNotice(async () => {
            const rows: { email: string | null }[] = await database("directus_users as users")
              .join("junction_directus_users_localteams as membership", "users.id", "membership.directus_users_id")
              .where({ "membership.localteam_id": result.team, "users.status": "active" })
              .whereNot("users.id", result.userId)
              .distinct("users.email");
            const bcc = [
              ...new Set(
                rows.flatMap(({ email: address }) => {
                  const checked = emailAddress.safeParse(address);
                  return checked.success ? [checked.data] : [];
                }),
              ),
            ];
            if (!bcc.length) return false;
            return mail.send({
              bcc,
              subject: `Verstärkung für dein Lokalteam ${result.name}`,
              html: `<p>Hallo liebes Lokalteam!</p><p>${html(firstName)} möchte bei euch mitmachen und hat sich für euer Lokalteam angemeldet. Wenn ihr Kontakt aufnehmen möchtet, schreibt gern an <a href="mailto:${html(encodeURIComponent(email))}">${html(email)}</a>.</p><p>Viele Grüße<br>Dein Stadt.Land.Klima!-Team</p>`,
            });
          }, "directus.localteam_registration.members_mail_failed");

        const [notify, membersNotified] = await Promise.all([notice, members]);
        extensionLog(logger, "info", "directus.localteam_registration.completed", {
          resource: "localteams",
          resourceId: result.team,
          outcome: "success",
        });
        return res.status(201).json({ name: result.name, notify, membersNotified });
      } catch (error) {
        if (error instanceof TeamStateChanged) return res.status(409).json({ code: "REGISTRATION_TEAM_CHANGED" });
        if (error instanceof DuplicateEmailError) return res.status(409).json({ code: "REGISTRATION_EMAIL_EXISTS" });
        extensionError(logger, "directus.localteam_registration.failed", error);
        return res.status(503).json({ code: "REGISTRATION_FAILED" });
      }
    });
  },
};
