import { z } from "zod";
import { municipalitySizes } from "../municipalityClassification";
import { SectorSchema, SectorSlugSchema } from "./sectors";
import { CatalogSchema } from "./search";
import { NullableTextSchema, AssetSchema } from "./content";

export const NumericSchema = z
  .union([z.number(), z.string().regex(/^-?\d+(?:\.\d+)?$/)])
  .nullable()
  .transform((value) => (value === null ? null : Number(value)));
export const PointSchema = z.object({
  type: z.literal("Point"),
  coordinates: z.tuple([z.number(), z.number()]),
});
export const MunicipalitySchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  ars: NullableTextSchema,
  status: z.string(),
  state: NullableTextSchema,
  population: NumericSchema.nullish().transform((v) => v ?? null),
  municipality_type: NullableTextSchema,
  climate_region_type: NullableTextSchema,
  description: NullableTextSchema,
  image: z.string().nullable().optional(),
  image_credits: NullableTextSchema,
  mayor: NullableTextSchema,
  party_mayor: NullableTextSchema,
  public_contact: NullableTextSchema,
  overall_status_comment: NullableTextSchema,
  date_created: NullableTextSchema,
  date_updated: NullableTextSchema,
  geolocation: PointSchema.nullish().transform((v) => v ?? null),
  localteam_id: z.string().nullable().optional(),
});
export const MeasureSchema = z.object({
  id: z.string(),
  measure_id: z.string(),
  name: z.string(),
  slug: z.string(),
  sector: SectorSlugSchema.nullish().transform((value) => value ?? null),
  sectorDetails: SectorSchema.nullish(),
  weight: NumericSchema,
  image: AssetSchema.transform((value) => (typeof value === "object" ? (value?.id ?? null) : value)),
  image_credits: NullableTextSchema,
  impact: NumericSchema,
  social_impact: z
    .number()
    .int()
    .min(0)
    .max(5)
    .nullish()
    .transform((value) => value ?? null),
  feasibility_economical: NumericSchema,
  feasibility_political: NumericSchema,
  description: NullableTextSchema,
  description_about: NullableTextSchema,
  description_benefit: NullableTextSchema,
  description_contribution: NullableTextSchema,
  description_implementation: NullableTextSchema,
  description_funding: NullableTextSchema,
  description_legal: NullableTextSchema,
  description_evaluation_criteria: NullableTextSchema,
  description_verification: NullableTextSchema,
  description_tutorial: NullableTextSchema,
});
export const ScoreSchema = z.object({
  id: z.string(),
  published: z.boolean().nullable(),
  preview_enabled: z.boolean().optional().default(false),
  percentage_rated: NumericSchema,
  score_total: NumericSchema,
  score_max: NumericSchema,
  score_points: NumericSchema,
  rank: z.number().nullable(),
  sector_scores: z
    .record(z.uuid(), NumericSchema)
    .nullish()
    .transform((value) => value ?? {}),
  score_agriculture: NumericSchema,
  score_buildings: NumericSchema,
  score_energy: NumericSchema,
  score_industry: NumericSchema,
  score_management: NumericSchema,
  score_transport: NumericSchema,
  date_created: NullableTextSchema,
  date_updated: NullableTextSchema,
});
export const RatingSchema = z.object({
  id: z.string(),
  measure_id: z.string(),
  rating: NumericSchema,
  applicable: z.boolean().nullable(),
  why_not_applicable: NullableTextSchema,
  current_progress: NullableTextSchema,
  source: NullableTextSchema,
  date_updated: NullableTextSchema,
});
export const TeamIdentitySchema = z.object({ id: z.string(), date_created: NullableTextSchema });
// Only structured facts may accompany a locked assessment. Team-authored
// descriptions, contact details, images and comments belong to the full view.
export const MunicipalityIdentitySchema = MunicipalitySchema.pick({
  id: true,
  name: true,
  slug: true,
  ars: true,
  status: true,
  state: true,
  population: true,
  municipality_type: true,
  climate_region_type: true,
  geolocation: true,
}).extend({ localteam_id: TeamIdentitySchema.nullable() });
export const MunicipalityDetailSchema = MunicipalitySchema.omit({ localteam_id: true }).extend({
  localteam_id: TeamIdentitySchema.nullable(),
});
export const RatingChangeSchema = z.object({
  at: z.iso.datetime({ offset: true }),
  measure: z.string(),
  before: z.number().min(0).max(1),
  after: z.number().min(0).max(1),
});
export type RatingChange = z.output<typeof RatingChangeSchema>;
export const MunicipalityPageSchema = z.object({
  selectedCatalogVersion: CatalogSchema,
  hasCurrentAssessment: z.boolean().optional(),
  municipality: MunicipalityIdentitySchema.nullable(),
  previewAuthorized: z.boolean(),
  directusData: z.object({
    municipalityScore: ScoreSchema.extend({
      assessedAt: z.iso.datetime({ offset: true }).nullable().optional(),
      changes: z.array(RatingChangeSchema).max(10).optional(),
      catalog_version: CatalogSchema,
      municipality: MunicipalityDetailSchema.extend({ size_class: z.enum(municipalitySizes).nullable() }),
    }).optional(),
    sectors: z.array(SectorSchema).default([]).optional(),
    ratingsBySector: z.record(SectorSlugSchema, z.array(RatingSchema.extend({ measure: MeasureSchema }))).optional(),
  }),
});
const StatisticsMunicipalitySchema = MunicipalitySchema.transform((row) => ({
  ...row,
  localteam_id: row.localteam_id ? { id: row.localteam_id } : null,
}));
export const ParticipationSchema = z.object({
  state: z.string().nullable(),
  type: z.enum(["big_city", "small_city"]).nullable(),
  total: z.number().int().nonnegative(),
  completed: z.number().int().nonnegative(),
  inProgress: z.number().int().nonnegative(),
});
export const StatisticsSchema = z.object({
  participation: z.array(ParticipationSchema).optional(),
  assessedAt: z.iso.datetime({ offset: true }).nullable().optional(),
  catalogVersion: CatalogSchema,
  municipalities: z.array(StatisticsMunicipalitySchema),
  scores: z.array(
    ScoreSchema.omit({ date_created: true, date_updated: true }).extend({
      catalog_version: CatalogSchema,
      municipality: StatisticsMunicipalitySchema,
    }),
  ),
  measures: z.array(MeasureSchema),
  ratings: z.array(
    RatingSchema.pick({ measure_id: true, rating: true, applicable: true }).extend({ localteam_id: z.string() }),
  ),
});
export type Statistics = z.output<typeof StatisticsSchema>;

const comparisonPublication = z.object({
  catalog_version: z.string(),
  published: z.boolean(),
  percentage_rated: NumericSchema,
});
const comparisonMunicipality = MunicipalitySchema.pick({
  id: true,
  name: true,
  slug: true,
  status: true,
  state: true,
  party_mayor: true,
  population: true,
  geolocation: true,
});
export const ComparisonScoreSchema = comparisonPublication.extend({
  municipality: comparisonMunicipality.extend({ localteam_id: z.string().nullish() }).nullable(),
});
export const ComparisonRatingSchema = z.object({
  rating: NumericSchema,
  applicable: z.boolean().nullable(),
  localteam_id: z.object({
    id: z.string(),
    municipality_name: z.string().optional(),
    municipality_id: z.array(comparisonMunicipality.extend({ scores: z.array(comparisonPublication) })),
  }),
});
export const MeasureComparisonSchema = z.object({
  ratings: z.array(ComparisonRatingSchema),
  unratedMunicipalities: z.array(z.object({ localteam_id: z.string(), name: z.string(), slug: z.string() })).optional(),
});
export type MeasureComparison = z.output<typeof MeasureComparisonSchema>;
