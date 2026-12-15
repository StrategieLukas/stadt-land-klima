import type { OrganisationContact, OrganisationTeam, OrganisationTeamJob } from "./contracts/content";
import type { TranslationKey } from "./translationKeys";

import { ORGANISATION_TEAM_CATEGORIES, type OrganisationTeamCategory } from "./organisationTeamKeys";
export { ORGANISATION_TEAM_CATEGORIES, type OrganisationTeamCategory };
export {
  LEGACY_TEAM_KEY_ALIASES,
  ORGANISATION_TEAM_STATUSES,
  legacyTeamKeys,
  resolveTeamKey,
  type OrganisationTeamStatus,
} from "./organisationTeamKeys";

export const COMPLETED_TEAM_COLOR = "#9d9d9c";

export const ORGANISATION_CATEGORY_LABELS = {
  local: "organisation.category.local",
  topic: "organisation.category.topic",
  project: "organisation.category.project",
  coordination: "organisation.category.coordination",
} as const satisfies Record<OrganisationTeamCategory, TranslationKey>;

export const ORGANISATION_CATEGORY_DESCRIPTIONS = {
  local: "organisation.category.local.description",
  topic: "organisation.category.topic.description",
  project: "organisation.category.project.description",
  coordination: "organisation.category.coordination.description",
} as const satisfies Record<OrganisationTeamCategory, TranslationKey>;

/** Brand tokens for the inner ring of the diagram; Team sections use tints of them. */
export const ORGANISATION_CATEGORY_COLORS = {
  local: "#3f8342", // olive-green
  topic: "#006e94", // stats-dark
  project: "#f27c00", // slk-orange
  coordination: "#ffd400", // rating-2 (brand yellow)
} as const satisfies Record<OrganisationTeamCategory, string>;

export function isOrganisationTeamCategory(value: string): value is OrganisationTeamCategory {
  return (ORGANISATION_TEAM_CATEGORIES as readonly string[]).includes(value);
}

/** Presentation model shared by the organisation page, diagram panel and member cards. */
export type OrganisationViewTeam = {
  key: string;
  label: string;
  /** Category colour, or neutral grey for completed project Teams. */
  color: string;
  category: OrganisationTeamCategory;
  completed: boolean;
  /** SVG path data (24 × 24) from `organisationTeamIcon`. */
  icon: string;
  /** The Lokalteams petal shows the map thumbnail and links to the map. */
  map: boolean;
  description: string | null;
  tasks: string[];
  email: string;
  contacts: OrganisationContact[];
  head: OrganisationTeam["head"];
  deputy: OrganisationTeam["deputy"];
  memberIds: string[];
  /** False for Teams that never post jobs; the panel then omits its jobs section. */
  acceptsJobs: boolean;
  jobs: OrganisationTeamJob[];
};

/** A selected category petal with its Teams, for the detail panel. */
export type OrganisationPanelCategory = {
  key: OrganisationTeamCategory;
  label: string;
  description: string;
  color: string;
  teams: OrganisationViewTeam[];
};
