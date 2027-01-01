import { RegistrationArsSchema } from "../shared/contracts/submissions";

export function localteamContactHref(municipality: string, intent: "contact" | "update" = "contact") {
  return `/contact?${new URLSearchParams({ type: "localteam", municipality, intent })}`;
}

export function localteamRegistrationHref(ars?: string | null, name?: string, mode?: "join") {
  const query = new URLSearchParams();
  const code = RegistrationArsSchema.safeParse(ars);
  if (mode) query.set("mode", mode);
  if (code.success) query.set("ars", code.data);
  if (name && (code.success || mode)) query.set("name", name);
  return query.size ? `/register_localteam?${query}` : "/register_localteam";
}
