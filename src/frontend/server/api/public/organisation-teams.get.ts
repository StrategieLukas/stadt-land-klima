import { z } from "zod";
import {
  OrganisationLeaderSchema,
  OrganisationTeamJobSchema,
  OrganisationTeamSchema,
  type OrganisationTeam,
} from "~/shared/contracts/content";
import { ORGANISATION_TEAM_CATEGORIES, legacyTeamKeys } from "~/shared/organisationTeams";
import { parseCms } from "~/server/utils/parseCms";
import { readPublicItems } from "../../utils/publicItems";
import { defineEventHandler, setResponseHeader } from "h3";
import { parseAuthentikMailGroups } from "../../utils/authentikMail";
import { readMailGroup } from "../../utils/mailRouting";
import { requestLog } from "../../utils/securityLogging";

// Relation permissions and this explicit opt-in both protect private user profiles.
const CmsLeaderSchema = OrganisationLeaderSchema.extend({ show_on_team_page: z.boolean().nullish() })
  .nullish()
  .transform((leader) => (leader?.show_on_team_page === true ? OrganisationLeaderSchema.parse(leader) : null));
const CmsMembershipSchema = z
  .object({
    directus_users_id: z.object({ id: z.string(), show_on_team_page: z.boolean().nullish() }).nullish(),
  })
  .nullish();
const CmsJobLinkSchema = z
  .object({ job_offers_id: OrganisationTeamJobSchema.extend({ status: z.string().nullish() }).nullish().catch(null) })
  .nullish();
const CmsTeamSchema = OrganisationTeamSchema.omit({ member_ids: true, jobs: true }).extend({
  head: CmsLeaderSchema,
  deputy: CmsLeaderSchema,
  members: z
    .array(CmsMembershipSchema)
    .nullish()
    .transform((rows) => [
      ...new Set(
        (rows ?? []).flatMap((row) =>
          row?.directus_users_id?.show_on_team_page === true ? [row.directus_users_id.id] : [],
        ),
      ),
    ]),
  jobs: z
    .array(CmsJobLinkSchema)
    .nullish()
    .transform((rows) => {
      const bySlug = new Map<string, z.output<typeof OrganisationTeamJobSchema>>();
      for (const row of rows ?? []) {
        const job = row?.job_offers_id;
        if (job?.status === "published") bySlug.set(job.slug, OrganisationTeamJobSchema.parse(job));
      }
      return [...bySlug.values()];
    }),
});

const leaderFields = (role: string) =>
  ["id", "first_name", "last_name", "avatar", "show_on_team_page"].map((field) => `${role}.${field}`);

export default defineEventHandler(async (event) => {
  const rows = await readPublicItems(
    "organisation_teams",
    {
      fields: [
        "team_key",
        "label",
        "category",
        "status",
        "description",
        "accepts_jobs",
        "email",
        "tasks",
        "contacts",
        ...leaderFields("head"),
        ...leaderFields("deputy"),
        "members.directus_users_id.id",
        "members.directus_users_id.show_on_team_page",
        "jobs.job_offers_id.slug",
        "jobs.job_offers_id.role_title",
        "jobs.job_offers_id.type",
        "jobs.job_offers_id.status",
      ],
      sort: ["sort", "team_key"],
    },
    5000,
  );
  const teams: OrganisationTeam[] = parseCms(z.array(CmsTeamSchema), rows)
    .map(({ members, ...team }) => ({ ...team, member_ids: members, jobs: team.accepts_jobs ? team.jobs : [] }))
    .sort(
      (a, b) =>
        ORGANISATION_TEAM_CATEGORIES.indexOf(a.category) - ORGANISATION_TEAM_CATEGORIES.indexOf(b.category) ||
        Number(a.status === "completed") - Number(b.status === "completed"),
    );
  const config = useRuntimeConfig();
  const groups = parseAuthentikMailGroups(config.authentikMailGroups ?? "");
  setResponseHeader(event, "Cache-Control", "public, max-age=60");
  return Promise.all(
    teams.map(async (team) => {
      // Accept settings written for the former diagram keys until every environment is updated.
      const groupId = [team.team_key, ...legacyTeamKeys(team.team_key)].map((key) => groups.get(key)).find(Boolean);
      if (!groupId) return team;
      try {
        const group = await readMailGroup(config, groupId);
        return { ...team, label: group.name, email: group.address };
      } catch {
        requestLog(event, "warn", "nuxt.organisation.authentik_unavailable", { resource: "organisation_teams" });
        return { ...team, email: null };
      }
    }),
  );
});
