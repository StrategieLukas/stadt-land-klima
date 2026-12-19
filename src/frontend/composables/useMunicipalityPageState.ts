import type { MaybeRef, Ref } from "vue";
import type { Catalog } from "~/shared/contracts/search";
import type { ScorePublication } from "~/shared/domain";
import { isMunicipalityScoreComplete } from "~/shared/municipality-score-publishing";
interface PageStateOptions {
  directusData: MaybeRef<{ municipalityScore?: ScorePublication | null | undefined } | null>;
  selectedCatalogVersion: MaybeRef<Catalog>;
  directusMuniBySlug: Ref<unknown>;
  slzArea: Ref<unknown>;
  slzPending: Ref<boolean>;
  directusMuniByArs: Ref<unknown>;
  previewAuthorized: MaybeRef<boolean>;
}

/** All possible page-view states. */
export const PAGE_VIEWS = Object.freeze({
  /** Municipality exists but has no complete public score or authorized preview. */
  LOCKED: "locked",

  /** Unpublished/incomplete score returned by the authorized server preview. */
  RATED_DRAFT: "rated-draft",

  /** Score is complete, but the URL uses a non-current catalog version. */
  RATED_OUTDATED: "rated-outdated",

  /** Score is published and every measure in the current catalog has a rating. */
  RATED_COMPLETE: "rated-complete",

  /** No score — waiting for the Stadt-Land-Zahl look-up to resolve. */
  LOADING: "loading",

  /** No score — municipality not in Directus but found in Stadt-Land-Zahl (ARS-based page). */
  SLZ_FOUND: "slz-found",

  /** Not found in Directus or Stadt-Land-Zahl. Triggers a 404. */
  NOT_FOUND: "not-found",
});

/**
 * @param {object} directusData          Approved response from the municipality server route.
 * @param {object} selectedCatalogVersion Plain object — current catalog version (not reactive).
 * @param {Ref}    directusMuniBySlug     Directus municipality record by slug (reactive Ref).
 * @param {Ref}    slzArea                Area data from Stadt-Land-Zahl (reactive Ref).
 * @param {Ref}    slzPending             Loading flag for the SLZ fetch (reactive Ref).
 * @param {Ref}    directusMuniByArs      Directus municipality by ARS that has a localteam (Ref).
 * @param {boolean} previewAuthorized     Authorization result from the server route.
 */
export function useMunicipalityPageState({
  directusData,
  selectedCatalogVersion,
  directusMuniBySlug,
  slzArea,
  slzPending,
  directusMuniByArs,
  previewAuthorized,
}: PageStateOptions) {
  const pageView = computed(() => {
    const score = unref(directusData)?.municipalityScore;
    if (score && unref(previewAuthorized)) return PAGE_VIEWS.RATED_DRAFT;
    if (isMunicipalityScoreComplete(score)) {
      return unref(selectedCatalogVersion).isCurrentFrontend ? PAGE_VIEWS.RATED_COMPLETE : PAGE_VIEWS.RATED_OUTDATED;
    }
    if (directusMuniBySlug.value) return PAGE_VIEWS.LOCKED;

    if (slzPending.value) return PAGE_VIEWS.LOADING;
    if (slzArea.value) return PAGE_VIEWS.SLZ_FOUND;
    return PAGE_VIEWS.NOT_FOUND;
  });

  /** True for all states that render the full <detail-municipality> component. */
  const isRatedView = computed(() => pageView.value.startsWith("rated-"));

  /** True when the SLZ-found area already has an active localteam in Directus. */
  const hasLocalteam = computed(() => !!directusMuniByArs.value);

  return { pageView, isRatedView, hasLocalteam, PAGE_VIEWS };
}
