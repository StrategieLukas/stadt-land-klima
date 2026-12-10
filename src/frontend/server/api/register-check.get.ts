import { z } from "zod";
import { RegistrationArsSchema } from "~/shared/contracts/submissions";
import { rateLimit } from "../utils/rateLimit";
import { registrationMunicipalities, registrationRating } from "../utils/registrationMunicipality";

const Query = z.object({ ars: RegistrationArsSchema, name: z.string().trim().min(1).max(200).optional() });

export default defineEventHandler(async (event) => {
  if (!(await rateLimit(event, "register-check"))) {
    throw createError({ statusCode: 429, statusMessage: "Too many requests" });
  }
  const query = Query.safeParse(getQuery(event));
  if (!query.success) throw createError({ statusCode: 400, statusMessage: "Invalid municipality" });

  const { matches } = await registrationMunicipalities(query.data.ars, query.data.name);
  const teams = matches.filter((item) => item.localteam_id);
  if (teams.length > 1) throw createError({ statusCode: 409, statusMessage: "Ambiguous municipality" });
  const municipality = teams[0];
  const score = municipality ? await registrationRating(municipality) : undefined;
  return {
    hasTeam: Boolean(municipality),
    slug: score?.published ? (municipality?.slug ?? null) : null,
    percentageRated: score?.percentage_rated ?? null,
    published: score?.published === true,
  };
});
