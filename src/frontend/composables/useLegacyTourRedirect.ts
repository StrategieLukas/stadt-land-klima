import { z } from "zod";
import { tourHref } from "~/shared/successProjectTour";
export async function useLegacyTourRedirect(kind: "tour" | "stop", slug: string): Promise<boolean> {
  const nuxtApp = useNuxtApp();
  const route = useRoute();
  // Ordinary event slugs return 404 from this compatibility lookup. Reuse
  // that negative result during hydration just like a successful lookup.
  const { data } = await useAsyncData(`legacy-tour:${kind}:${slug}`, async () => {
    try {
      return z
        .object({
          found: z.boolean(),
          data: z.object({ slug: z.string(), tour: z.object({ slug: z.string() }).optional() }),
        })
        .parse(await $fetch("/api/public/legacy-tour-redirect", { query: { kind, slug } }));
    } catch {
      return { found: false as const, data: null };
    }
  });
  const result = data.value;
  if (!result?.found) return false;
  try {
    const row = result.data;
    if (kind === "stop" && !row.tour) return false;
    const href = kind === "tour" ? tourHref(row) : `/projects/tours/${row.tour!.slug}/${row.slug}`;
    await nuxtApp.runWithContext(() =>
      navigateTo(href + route.fullPath.slice(route.path.length), { redirectCode: 301, replace: true }),
    );
    return true;
  } catch {
    return false;
  }
}
