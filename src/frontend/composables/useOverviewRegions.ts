import { ref, shallowRef, watch, type ComputedRef } from "vue";
import {
  OverviewRegionsSchema,
  type MunicipalityOverview,
  type OverviewRegion,
} from "~/shared/contracts/municipalityOverview";
import { requestErrorStatus } from "~/shared/requestError";
import { checkedOverviewUrl } from "~/utils/municipalityOverview";

/** Each selector becomes usable as soon as its own snapshot-pinned options arrive. */
export function useOverviewRegions(
  context: ComputedRef<MunicipalityOverview | null>,
  level: "state" | "district",
  onStale: () => Promise<void>,
) {
  const options = shallowRef<OverviewRegion[]>([]);
  const loading = ref(false);
  const failed = ref(false);

  watch(
    context,
    async (active, _, onCleanup) => {
      options.value = [];
      failed.value = false;
      loading.value = false;
      if (!active || (level === "district" && !active.scope.state_ars)) return;

      const controller = new AbortController();
      onCleanup(() => {
        controller.abort();
      });
      const { signal } = controller;
      loading.value = true;
      try {
        const url = checkedOverviewUrl(active.links.regions, active.collection, "regions", active.snapshot_id);
        const page = OverviewRegionsSchema.parse(
          await $fetch(url, {
            query: { level, parent_ars: level === "district" ? active.scope.state_ars : undefined },
            signal,
            timeout: 10000,
            retry: 0,
          }),
        );
        if (page.snapshot_id !== active.snapshot_id) throw new Error("Mismatched region context");
        if (!signal.aborted) options.value = page.results;
      } catch (failure) {
        if (signal.aborted) return;
        failed.value = true;
        if (requestErrorStatus(failure) === 409) void onStale();
      } finally {
        if (!signal.aborted) loading.value = false;
      }
    },
    { flush: "sync" },
  );

  return { options, loading, failed };
}
