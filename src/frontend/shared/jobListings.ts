import type { JobType } from "./contracts/jobs";
import type { TranslationKey } from "./translationKeys";

export const JOB_LISTINGS = {
  employment: {
    id: "static_jobs_employment",
    url: "/job-market",
    titleKey: "jobs.heading.employment",
    descriptionKey: "jobs.listing.employment.description",
    iconSlug: "mdi:briefcase-outline",
    types: ["full_time", "part_time"],
  },
  working_student: {
    id: "static_jobs_working_student",
    url: "/werkstudis",
    titleKey: "jobs.listing.working_student.title",
    descriptionKey: "jobs.listing.working_student.description",
    iconSlug: "mdi:book-open-page-variant-outline",
    types: ["working_student"],
  },
  internship: {
    id: "static_jobs_internship",
    url: "/praktikum",
    titleKey: "jobs.type.internship",
    descriptionKey: "jobs.listing.internship.description",
    iconSlug: "mdi:clipboard-text-outline",
    types: ["internship"],
  },
  volunteer: {
    id: "static_jobs_volunteer",
    url: "/ehrenamt",
    titleKey: "jobs.heading.volunteer",
    descriptionKey: "jobs.listing.volunteer.description",
    iconSlug: "mdi:hand-heart-outline",
    types: ["volunteer"],
  },
} as const satisfies Record<
  string,
  {
    id: string;
    url: string;
    titleKey: TranslationKey;
    descriptionKey: TranslationKey;
    iconSlug: string;
    types: readonly JobType[];
  }
>;

export type JobListingCategory = keyof typeof JOB_LISTINGS;
