import type { JobType } from "./contracts/jobs";
import type { TranslationKey } from "./translationKeys";

export const JOB_LISTINGS = {
  employment: {
    id: "static_jobs",
    url: "/jobs",
    titleKey: "jobs.heading.employment",
    descriptionKey: "jobs.listing.employment.description",
    types: ["full_time", "part_time"],
  },
  working_student: {
    id: "static_jobs_working_student",
    url: "/werkstudis",
    titleKey: "jobs.listing.working_student.title",
    descriptionKey: "jobs.listing.working_student.description",
    types: ["working_student"],
  },
  internship: {
    id: "static_jobs_internship",
    url: "/praktikum",
    titleKey: "jobs.type.internship",
    descriptionKey: "jobs.listing.internship.description",
    types: ["internship"],
  },
  volunteer: {
    id: "static_jobs_volunteer",
    url: "/ehrenamt",
    titleKey: "jobs.heading.volunteer",
    descriptionKey: "jobs.listing.volunteer.description",
    types: ["volunteer"],
  },
} as const satisfies Record<
  string,
  { id: string; url: string; titleKey: TranslationKey; descriptionKey: TranslationKey; types: readonly JobType[] }
>;

export type JobListingCategory = keyof typeof JOB_LISTINGS;
