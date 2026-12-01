import { readWithOrganisationDarkLogo } from "~/server/utils/organisationLogos";
import { readItems } from "@directus/sdk";
import { createError, defineEventHandler, getQuery, setResponseHeader } from "h3";
import { createTypedDirectusServerClient } from "../../utils/directusServerClient";
import type { DirectusSchema } from "../../types/directus";
import { JobsListResponseSchema } from "~/shared/contracts/jobs";
import { JOB_LISTINGS } from "~/shared/jobListings";

export default defineEventHandler(async (event) => {
  const { category } = getQuery(event);
  const listing = Object.entries(JOB_LISTINGS).find(([key]) => key === category)?.[1];
  if (category !== undefined && !listing)
    throw createError({ statusCode: 400, statusMessage: "Invalid job listing category" });

  setResponseHeader(event, "Cache-Control", "public, max-age=60");
  const client = createTypedDirectusServerClient<DirectusSchema>();

  const jobs = await readWithOrganisationDarkLogo((includeDarkLogo) =>
    client.request(
      readItems("job_offers", {
        filter: {
          status: { _eq: "published" },
          ...(listing ? { type: { _in: [...listing.types] } } : {}),
        },
        fields: [
          "id",
          "slug",
          "role_title",
          "type",
          "start_date",
          "end_date",
          "weekly_hours",
          "salary",
          "hourly_wage",
          {
            organisation: [
              "id",
              "name",
              "link",
              { logo: ["id", "type"] },
              ...(includeDarkLogo ? [{ logo_dark: ["id" as const, "type" as const] }] : []),
            ],
          },
        ],
        sort: ["-date_created"],
        limit: 50,
      }),
    ),
  );

  // Build allowlisted response — only approved fields reach the browser
  const response = {
    jobs: jobs.map((job) => ({
      id: job.id,
      slug: job.slug,
      role_title: job.role_title,
      type: job.type,
      start_date: job.start_date ?? null,
      end_date: job.end_date ?? null,
      weekly_hours: job.weekly_hours ?? null,
      salary: job.salary ?? null,
      hourly_wage: job.hourly_wage ?? null,
      organisation: job.organisation
        ? {
            id: job.organisation.id,
            name: job.organisation.name,
            link: job.organisation.link ?? null,
            logo: job.organisation.logo
              ? {
                  id: job.organisation.logo.id,
                  type: job.organisation.logo.type ?? null,
                }
              : null,
            logo_dark: job.organisation.logo_dark
              ? {
                  id: job.organisation.logo_dark.id,
                  type: job.organisation.logo_dark.type ?? null,
                }
              : null,
          }
        : null,
    })),
  };

  // Validate against public contract before returning
  const parsed = JobsListResponseSchema.safeParse(response);
  if (!parsed.success) throw createError({ statusCode: 502, statusMessage: "Invalid jobs response" });
  return parsed.data;
});
