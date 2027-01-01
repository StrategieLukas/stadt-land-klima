import { z } from "zod";
const requiredText = (max: number) => z.string().trim().min(1).max(max);
const email = requiredText(255).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
const captcha = z.string().min(1).max(20000);
const mathChallenge = z.object({
  token: z.string().min(1).max(4096),
  answer: z.string().min(1).max(10),
});
export const FeedbackTypeSchema = z.enum([
  "legal",
  "illegal_content",
  "privacy_request",
  "bug",
  "inaccuracy",
  "suggestion",
  "cooperation",
  "press",
  "localteam",
  "thesis",
  "other",
]);
// Keep old bookmarks and already-open forms usable across the rollout.
export const FeedbackInputTypeSchema = z.preprocess(
  (value) => (value === "onboarding" || value === "localteam_join" ? "localteam" : value),
  FeedbackTypeSchema,
);
export type FeedbackType = z.infer<typeof FeedbackTypeSchema>;
export const screenshotMaxLength = 700_000;
export const supportsFeedbackScreenshot = (type: string) => type === "bug" || type === "suggestion";
export const FeedbackRequestSchema = z
  .strictObject({
    title: requiredText(200),
    type: FeedbackInputTypeSchema,
    screenshot: z.string().min(4).max(screenshotMaxLength).optional(),
    content: requiredText(5000),
    name: z.string().trim().max(200),
    contact: z.union([email, z.literal("")]),
    notice: z
      .strictObject({
        location: requiredText(2000).refine((value) => {
          try {
            const url = new URL(value);
            return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password;
          } catch {
            return false;
          }
        }),
        goodFaith: z.literal(true),
        contactException: z.boolean(),
      })
      .optional(),
    sendCopy: z.boolean().default(false),
    altcha: captcha,
    mathChallenge,
  })
  .refine(({ type, screenshot }) => screenshot === undefined || supportsFeedbackScreenshot(type))
  .refine(({ type, notice, name, contact }) =>
    type === "illegal_content"
      ? Boolean(notice && (notice.contactException ? !name && !contact : name && contact))
      : Boolean(!notice && name && contact),
  );
export type FeedbackRequest = z.input<typeof FeedbackRequestSchema>;
export const RegistrationArsSchema = z.string().regex(/^(0[1-9]|1[0-6])\d{10}$/);
export const RegistrationRequestSchema = z.strictObject({
  mode: z.enum(["create", "join"]),
  firstName: requiredText(200),
  lastName: requiredText(200),
  email: email.toLowerCase().pipe(z.email()),
  phone: z
    .string()
    .trim()
    .regex(/^\+[1-9][0-9]{6,14}$/)
    .optional(),
  ars: RegistrationArsSchema,
  municipalityName: requiredText(200).regex(/^[^\r\n]+$/),
  population: z.number().int().min(0).max(2147483647).nullable().optional(),
  state: z.string().trim().max(100).nullable().optional(),
  geolocation: z
    .object({
      type: z.literal("Point"),
      coordinates: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
    })
    .nullable()
    .optional(),
  notifyMembers: z.boolean().default(false),
  altcha: captcha,
  mathChallenge,
});
export type RegistrationRequest = z.input<typeof RegistrationRequestSchema>;
export const NewsletterRequestSchema = z.strictObject({
  email,
  altcha: captcha,
  mathChallenge,
  name: z.string().trim().max(255).optional(),
  listIds: z.array(z.number().int().positive()).min(1).max(50).optional(),
});
export type NewsletterRequest = z.input<typeof NewsletterRequestSchema>;
export const GenericFormRequestSchema = z.strictObject({
  formUuid: z.string().min(1).max(100),
  entityType: z.string().regex(/^[a-z_]{1,100}$/),
  entityUuid: z.string().regex(/^[\w-]{1,100}$/),
  formKey: z.string().max(120).optional(),
  formTitle: z.string().max(180).optional(),
  pagePath: z.string().max(500).optional(),
  notificationEmail: z.string().max(255).optional(),
  sendCopy: z.boolean().optional(),
  altcha: captcha,
  mathChallenge,
  fields: z
    .array(
      z.strictObject({
        name: z.string().max(80),
        label: z.string().max(180),
        type: z.enum(["text", "email", "textarea", "select", "checkbox"]),
        required: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(50),
  values: z.record(z.string(), z.union([z.string().max(5000), z.boolean(), z.array(z.string().max(5000)).max(50)])),
});
export type GenericFormRequest = z.input<typeof GenericFormRequestSchema>;
export const WahlcheckCompletionRequestSchema = z.strictObject({ electionId: z.uuid() });

export const NewsletterListsSchema = z.object({
  data: z.object({
    results: z.array(
      z.object({
        id: z.number().int().positive(),
        name: z.string(),
        description: z.string().nullish(),
        type: z.string(),
      }),
    ),
  }),
});
export const MeasureCatalogPdfRequestSchema = z.strictObject({ catalogId: z.uuid().toLowerCase() });
export const MunicipalityPdfRequestSchema = z.strictObject({
  includeSectors: z.boolean().optional(),
  slug: z
    .string()
    .regex(/^[a-z0-9-]{1,160}$/)
    .optional(),
  catalogVersion: z.string().regex(/^(?!\.{1,2}$)[a-z0-9._-]{1,100}$/),
});
export const ElectionPdfRequestSchema = MunicipalityPdfRequestSchema.omit({ slug: true, includeSectors: true }).extend({
  municipalitySlug: z.string().regex(/^[a-z0-9-]{1,160}$/),
  measures: z
    .array(
      z.object({
        measure_id: z.string().max(100),
        name: z.string().max(500),
        sector: z.string().max(100),
        potential: z.number(),
        weight: z.number(),
        rating: z.union([z.number(), z.string().max(100)]).nullable(),
        impact: z.union([z.number(), z.string().max(100)]).nullable(),
        feasibility_political: z.number(),
        feasibility_economical: z.number(),
        difficulty: z.number(),
        description_benefit: z.string().max(20000).nullish(),
        description_contribution: z.string().max(20000).nullish(),
        currentProgress: z.string().max(20000),
        politicalDemand: z.string().max(20000),
      }),
    )
    .max(100),
});

export type WahlcheckCompletionRequest = z.input<typeof WahlcheckCompletionRequestSchema>;
