import { z } from "zod";
import { HttpLinkSchema } from "./content";

export const MunicipalityArsSchema = z.string().regex(/^(0[1-9]|1[0-6])\d{10}$/);
export const LocalGroupAreaSlugSchema = z.string().regex(/^[a-z0-9-]{1,160}$/);
export const LocalGroupLogoSchema = z.object({
  id: z.uuid(),
  type: z.enum(["image/jpeg", "image/png", "image/webp", "image/svg+xml"]),
});
export const LocalGroupSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1).max(255),
  url: HttpLinkSchema.max(2048)
    .regex(/^https?:\/\//i)
    .refine((value) => {
      const url = URL.parse(value);
      return url && !url.username && !url.password;
    }),
  logo: LocalGroupLogoSchema.nullable(),
});
export const LocalGroupsResponseSchema = z.object({
  area: z.object({ ars: MunicipalityArsSchema, name: z.string().min(1).max(255) }).nullable(),
  groups: z.array(LocalGroupSchema).max(100),
});
export type LocalGroup = z.output<typeof LocalGroupSchema>;
