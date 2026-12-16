/** Petal order in the organisation diagram, clockwise from the top. */
export const ORGANISATION_TEAM_CATEGORIES = ["coordination", "topic", "project", "local"] as const;
export type OrganisationTeamCategory = (typeof ORGANISATION_TEAM_CATEGORIES)[number];
export const ORGANISATION_TEAM_STATUSES = ["active", "completed"] as const;
export type OrganisationTeamStatus = (typeof ORGANISATION_TEAM_STATUSES)[number];

// Board must be renamed before the treasurer joins it during import.
export const LEGACY_TEAM_KEY_ALIASES: Readonly<Record<string, string>> = {
  lokalteams: "localteams",
  kommunikation: "public_relations",
  technik: "software_development",
  massnahmen: "measure_development",
  finance: "finances",
  steuerkreis: "planning_team",
  vorstand: "board",
  kassenwart: "board",
};

export function resolveTeamKey(key: string): string {
  return Object.hasOwn(LEGACY_TEAM_KEY_ALIASES, key) ? LEGACY_TEAM_KEY_ALIASES[key]! : key;
}

/** Legacy keys that still identify a current Team, for configuration lookups during the transition. */
export function legacyTeamKeys(key: string): string[] {
  return Object.entries(LEGACY_TEAM_KEY_ALIASES)
    .filter(([, current]) => current === key)
    .map(([legacy]) => legacy);
}

export const ORGANISATION_TEAM_KEY = /^[a-z][a-z0-9_-]{0,49}$/;
