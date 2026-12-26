import type { Accountability, ApiExtensionContext } from "@directus/types";

type Database = ApiExtensionContext["database"];
type LocalAction = "roster" | "invite" | "readDocuments" | "writeDocuments";

// These operations use privileged services or private tables. An ordinary
// membership, a role label, or general read access alone cannot authorize them.
export function authorizedLocalteams(db: Database, actor: Accountability, action: LocalAction) {
  const teams = db("junction_directus_users_localteams as membership")
    .join("directus_users as account", "account.id", "membership.directus_users_id")
    .join("directus_roles as primary_role", "primary_role.id", "account.role")
    .select("membership.localteam_id")
    .whereNotNull("membership.localteam_id");
  if (!actor.user || !actor.role || !actor.app || actor.share) return teams.whereRaw("false");

  // Restrict the additional local duty to editorial accounts. In particular,
  // service identities, reviewers and category-scoped administrators stay out.
  teams
    .where({ "account.id": actor.user, "account.status": "active", "account.role": actor.role })
    .whereIn("primary_role.name", ["LokalteamMitglied", "ErfolgsprojekteRedaktion"]);

  function grant(policy: string, collection: string, operation: string, field: string) {
    return (
      db("directus_access as assignment")
        .join("directus_policies as policy", "policy.id", "assignment.policy")
        .join("directus_permissions as permission", "permission.policy", "policy.id")
        .where({
          "policy.name": policy,
          "policy.admin_access": false,
          "policy.app_access": false,
          "policy.enforce_tfa": false,
          "permission.collection": collection,
          "permission.action": operation,
        })
        // The three maintained local policies are unrestricted by IP. Never
        // treat a conditional grant as unconditional when reading assignments.
        .whereNull("policy.ip_access")
        .whereRaw("? = ANY(string_to_array(permission.fields, ','))", [field])
        .where((scope) => {
          scope
            .where((personal) => personal.whereNull("assignment.role").where("assignment.user", actor.user))
            .orWhere((inherited) => inherited.whereNull("assignment.user").whereIn("assignment.role", actor.roles));
        })
    );
  }

  teams.whereExists(grant("Lokalteam-Mitglied", "localteams", "read", "id"));
  if (action === "roster") {
    return teams
      .where("account.verified", true)
      .whereExists(grant("Lokalteam-Mitglied", "localteams", "read", "roster"));
  }
  if (action === "invite") {
    return teams
      .join("localteams as team", "team.id", "membership.localteam_id")
      .where({ "team.admin_id": actor.user, "account.verified": true })
      .whereExists(grant("Lokalteam-Einladung-Mitglieder", "editors", "create", "invite_email"));
  }
  teams.whereExists(grant("Lokalteam-Bewertung", "ratings_measures", "read", "source_documents"));
  if (action === "writeDocuments") {
    teams.whereExists(grant("Lokalteam-Bewertung", "ratings_measures", "update", "source"));
  }
  return teams;
}
