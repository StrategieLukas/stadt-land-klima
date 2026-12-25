import { z } from "zod";
import { parseGeoCenter, parseGeoData, type GeoData } from "~/shared/contracts/geometry";
import { MunicipalitiesResponseSchema, type PublicMunicipality } from "~/shared/contracts/search";
import { isMunicipalityScoreComplete } from "~/shared/municipality-score-publishing";
import { clientFailure } from "~/shared/securityLog";

type NearbyArea = {
  ars: string;
  name: string;
  prefix: string;
  catalog: string;
  ctaType: "complete" | "in-progress" | "none" | "unknown";
  isComplete: boolean;
  slug: string | null;
  scoreTotal: number | null;
  geoCenter: { coordinates: [number, number] } | null;
  geoArea: GeoData | null;
};
const borderingAreas = z.object({
  bordering_municipalities: z
    .array(
      z.object({
        ars: z.string().regex(/^\d{12}$/),
        name: z.string(),
        prefix: z.string(),
        geo_center: z.unknown().optional(),
        geo_area: z.unknown().optional(),
      }),
    )
    .max(200),
});

async function loadNearbyAreas(
  baseUrl: string,
  ars: string,
  catalog: string,
  catalogId: string,
  signal: AbortSignal,
): Promise<NearbyArea[]> {
  const { bordering_municipalities: areas } = borderingAreas.parse(
    await $fetch(`${baseUrl}/api/areas/${encodeURIComponent(ars)}/bordering-municipalities/`, { signal, retry: 0 }),
  );
  signal.throwIfAborted();
  if (!areas.length) return [];

  // The page already resolved this catalogue. Join the batch by ARS, preserving the border order.
  const neighbors = new Map(areas.map((area) => [area.ars, area]));
  const teams = new Set<string>();
  let byArs: Map<string | null | undefined, PublicMunicipality> | undefined;
  try {
    const { municipalities, teamAreas } = MunicipalitiesResponseSchema.parse(
      await $fetch("/api/public/area-municipalities", {
        query: { ars: [...neighbors.keys()].join(","), v: catalog },
        signal,
        retry: 0,
      }),
    );
    for (const code of teamAreas) teams.add(code);
    byArs = new Map(municipalities.map((row) => [row.ars, row]));
  } catch (error) {
    signal.throwIfAborted();
    // The statistics link remains useful. A failed lookup cannot establish that a team is absent.
    clientFailure("app.components.NearbyMunicipalitiesCarousel.failed", error);
  }
  return [...neighbors.values()].map((area) => {
    const municipality = byArs?.get(area.ars);
    const score = municipality?.scores.find(({ catalog_version: version }) =>
      typeof version === "string" ? version === catalogId : version?.id === catalogId && version.name === catalog,
    );
    const slug = isMunicipalityScoreComplete(score) ? (municipality?.slug ?? null) : null;
    const isComplete = !!slug;
    const center = parseGeoCenter(area.geo_center);
    return {
      ars: area.ars,
      name: area.name,
      prefix: area.prefix,
      catalog,
      ctaType: !byArs
        ? "unknown"
        : isComplete
          ? "complete"
          : municipality?.localteam_id || teams.has(area.ars)
            ? "in-progress"
            : "none",
      isComplete,
      slug,
      scoreTotal: score?.score_total == null ? null : Number(score.score_total),
      geoCenter: center ? { coordinates: [center.lon, center.lat] } : null,
      geoArea: parseGeoData(area.geo_area),
    };
  });
}

export function useNearbyMunicipalities(props: {
  ars: string;
  catalogVersionName: string;
  catalogVersionId: string | number;
}) {
  const baseUrl = useRuntimeConfig().public.stadtlandzahlBaseUrl;
  const nearbyAreas = ref<NearbyArea[]>([]);
  const loading = ref(false);
  const loaded = ref(false);
  onMounted(() => {
    watch(
      [() => props.ars, () => props.catalogVersionName, () => String(props.catalogVersionId)],
      async ([ars, catalog, catalogId], _, onCleanup) => {
        const controller = new AbortController();
        const { signal } = controller;
        onCleanup(() => {
          controller.abort();
        });
        loading.value = true;
        try {
          const areas = ars ? await loadNearbyAreas(baseUrl, ars, catalog, catalogId, signal) : [];
          if (!signal.aborted) nearbyAreas.value = areas;
        } catch (error) {
          if (signal.aborted) return;
          nearbyAreas.value = [];
          clientFailure("app.components.NearbyMunicipalitiesCarousel.failed", error);
        } finally {
          if (!signal.aborted) {
            loading.value = false;
            loaded.value = true;
          }
        }
      },
      { immediate: true },
    );
  });
  return { nearbyAreas, loading, loaded };
}
