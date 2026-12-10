export function localteamContactHref(municipality: string) {
  return `/contact?${new URLSearchParams({ type: "localteam_join", municipality })}`;
}

export function localteamRegistrationHref(ars?: string | null, name?: string) {
  if (!ars || !/^(0[1-9]|1[0-6])\d{10}$/.test(ars)) return "/register_localteam";
  const query = new URLSearchParams({ ars });
  if (name) query.set("name", name);
  return `/register_localteam?${query}`;
}
