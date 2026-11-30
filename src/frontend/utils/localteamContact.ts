export function localteamJoinHref(municipality?: string) {
  const query = new URLSearchParams({ type: "localteam_join" });
  if (municipality) query.set("municipality", municipality);
  return `/contact?${query}`;
}
