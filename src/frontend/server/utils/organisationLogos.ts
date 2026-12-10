import type { PublicOrganisation } from "~/shared/contracts/jobs";
import type { DirectusAssets } from "../types/directus";
import { z } from "zod";

const MissingDarkLogoErrorSchema = z.object({
  errors: z
    .array(
      z.object({
        message: z.string(),
        extensions: z.object({ code: z.enum(["FORBIDDEN", "INVALID_QUERY"]) }),
      }),
    )
    .min(1),
});

/** Keep legacy logos readable while the optional field and private policy await import. */
export async function readWithOrganisationDarkLogo<T>(read: (includeDarkLogo: boolean) => Promise<T>): Promise<T> {
  try {
    return await read(true);
  } catch (error) {
    const parsed = MissingDarkLogoErrorSchema.safeParse(error);
    if (
      !parsed.success ||
      !parsed.data.errors.every(
        ({ message }) => /["']logo_dark["']/.test(message) && /["']organisations["']/.test(message),
      )
    )
      throw error;
    return read(false);
  }
}

export function publicJobOrganisation(
  organisation: {
    id: number;
    name: string;
    link?: string | null;
    logo?: DirectusAssets | null;
    logo_dark?: DirectusAssets | null;
  } | null,
): PublicOrganisation | null {
  if (!organisation) return null;
  const logo = (file: DirectusAssets | null | undefined) => (file ? { id: file.id, type: file.type ?? null } : null);
  return {
    id: organisation.id,
    name: organisation.name,
    link: organisation.link ?? null,
    logo: logo(organisation.logo),
    logo_dark: logo(organisation.logo_dark),
  };
}
