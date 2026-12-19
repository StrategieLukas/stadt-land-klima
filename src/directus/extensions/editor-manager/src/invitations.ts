import { createError } from "@directus/errors";
import type { AbstractServiceOptions, ApiExtensionContext } from "@directus/types";
import { z } from "zod";

export const emailAddress = z.string().trim().toLowerCase().max(254).pipe(z.email());
export const phoneNumber = z
  .string()
  .trim()
  .regex(/^\+[1-9][0-9]{6,14}$/);
export const DuplicateEmailError = createError("REGISTRATION_EMAIL_EXISTS", "An account already uses this email.", 409);

type Users = {
  getUserByEmail(email: string): Promise<unknown>;
  inviteUrl(email: string, url: null): string;
};

export async function createLocalteamUser(
  services: ApiExtensionContext["services"],
  options: AbstractServiceOptions & { knex: ApiExtensionContext["database"] },
  data: { email: string; first_name?: string; last_name?: string; phone?: string },
  roleName: "LokalteamMitglied" | "LokalteamAdmin",
  localteamId?: string,
  reserveInvitation?: () => Promise<void>,
) {
  const users = new services.UsersService(options);
  const native = users as unknown as Users;
  await options.knex.raw("SELECT pg_advisory_xact_lock(hashtext(?), hashtext(?))", ["localteam-user", data.email]);
  if (await native.getUserByEmail(data.email)) throw new DuplicateEmailError();

  const roles = await new services.RolesService(options).readByQuery({
    fields: ["id"],
    filter: { name: { _eq: roleName } },
    limit: 2,
  });
  const role = roles.length === 1 && roles[0]?.id;
  if (typeof role !== "string") throw new Error("Localteam role is missing or ambiguous.");

  await reserveInvitation?.();
  const id = await users.createOne({
    ...data,
    role,
    verified: false,
    status: localteamId ? "invited" : "active",
    ...(localteamId ? { localteams: [{ localteam_id: localteamId }] } : {}),
  });
  return { id, inviteUrl: () => native.inviteUrl(data.email, null) };
}

export async function sendLocalteamInvitation(
  services: ApiExtensionContext["services"],
  options: AbstractServiceOptions,
  data: { url: string; email: string; municipalityName: string; inviterName?: string },
) {
  const delivery = await new services.MailService(options).send({
    to: data.email,
    subject: "Willkommen bei Stadt.Land.Klima!",
    template: {
      name: "email-template-invite",
      data: {
        url: data.url,
        fullName: data.inviterName,
        municipality_name: data.municipalityName,
      },
    },
  });
  if (delivery == null) throw new Error("Localteam invitation mail was cancelled.");
}
