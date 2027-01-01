import { regionalAssessments } from "~/utils/campaign";
import { MapResponseSchema } from "~/shared/contracts/map";

async function loadAssessments() {
  return MapResponseSchema.parse(await $fetch("/api/public/map"));
}
export function useCampaignData(region: () => string) {
  const { data, status } = useAsyncData("campaign-assessments", loadAssessments);
  const rows = computed(() => regionalAssessments(data.value?.scores ?? [], region()));
  const catalog = computed(() => data.value?.catalogVersion.name);
  return { rows, status, catalog };
}
