export const ORGANISATION_TEAM_CATEGORIES = ["local", "topic", "project", "coordination"] as const;
export type OrganisationTeamCategory = (typeof ORGANISATION_TEAM_CATEGORIES)[number];

type LegacyTeamMigration = {
  legacy: string;
  key: string;
  category: OrganisationTeamCategory;
  label: string;
  /** Initial job setting for the renamed Team; editors can change it afterwards. */
  acceptsJobs: boolean;
};

/**
 * Legacy organisation diagram keys and their replacement Teams. Order matters: a key whose
 * target already exists is merged into it, so the board is renamed before the treasurer joins it.
 * The frontend keeps the same aliases in `src/frontend/shared/organisationTeams.ts` for old links.
 */
export const LEGACY_ORGANISATION_TEAMS: readonly LegacyTeamMigration[] = [
  { legacy: "lokalteams", key: "localteams", category: "local", label: "Lokalteams", acceptsJobs: true },
  {
    legacy: "kommunikation",
    key: "public_relations",
    category: "topic",
    label: "Öffentlichkeitsarbeit",
    acceptsJobs: true,
  },
  {
    legacy: "technik",
    key: "software_development",
    category: "topic",
    label: "Softwareentwicklung",
    acceptsJobs: true,
  },
  {
    legacy: "massnahmen",
    key: "measure_development",
    category: "topic",
    label: "Maßnahmenentwicklung",
    acceptsJobs: true,
  },
  { legacy: "finance", key: "finances", category: "topic", label: "Finanzen", acceptsJobs: true },
  { legacy: "steuerkreis", key: "planning_team", category: "coordination", label: "Planungsteam", acceptsJobs: false },
  { legacy: "vorstand", key: "board", category: "coordination", label: "Vereinsvorstand", acceptsJobs: false },
  { legacy: "kassenwart", key: "board", category: "coordination", label: "Vereinsvorstand", acceptsJobs: false },
];

/** Maps one stored `directus_users.slk_team` value to the current Team key. */
export function migratedTeamKey(value: string): string {
  return LEGACY_ORGANISATION_TEAMS.find(({ legacy }) => legacy === value)?.key ?? value;
}

/** Normalizes the legacy JSON column; unknown shapes contribute no memberships. */
export function legacyMembershipKeys(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((entry): entry is string => typeof entry === "string").map(migratedTeamKey))];
}
