import { createError } from "@directus/errors";
import { defineHook } from "@directus/extensions-sdk";
import type { FilterHandler } from "@directus/types";

const ImmutableKey = createError(
  "IMMUTABLE_TEAM_KEY",
  "Der interne Schlüssel eines Teams kann nach dem Anlegen nicht geändert werden.",
  400,
);
const IneligibleTeam = createError("INELIGIBLE_JOB_TEAM", "Wähle ein Team aus, das offene Stellen anbietet.", 400);

export default defineHook(({ filter }) => {
  // Give Studio useful validation errors. The database guards also cover concurrent changes and imports.
  filter<Record<string, unknown>>("organisation_teams.items.update", async (payload, meta, { database }) => {
    if (!("team_key" in payload)) return payload;
    const keys = Array.isArray(meta.keys) ? meta.keys : [];
    if (keys.length !== 1 || typeof payload.team_key !== "string") throw new ImmutableKey();
    const team = await database("organisation_teams").where({ id: keys[0] }).first("team_key");
    if (team?.team_key !== payload.team_key) throw new ImmutableKey();
    return payload;
  });

  const validateLink: FilterHandler<Record<string, unknown>> = async (payload, _meta, { database }) => {
    if (!("organisation_teams_id" in payload)) return payload;
    const relation = payload.organisation_teams_id;
    const id = relation && typeof relation === "object" && "id" in relation ? relation.id : relation;
    if (typeof id !== "string" || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)) throw new IneligibleTeam();
    const eligible = await database("organisation_teams").where({ id, accepts_jobs: true }).first("id");
    if (!eligible) throw new IneligibleTeam();
    return payload;
  };
  filter("job_offers_organisation_teams.items.create", validateLink);
  filter("job_offers_organisation_teams.items.update", validateLink);
});
