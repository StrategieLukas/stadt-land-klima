import { sectorDescription, sectorTitle, type MeasureSector } from "~/shared/contracts/sectors";

export function useSectorPresentation() {
  const { $locale, $t } = useNuxtApp();
  const {
    public: { clientDirectusUrl },
  } = useRuntimeConfig();

  return {
    sectorLabel: (sector: MeasureSector | null | undefined) =>
      sector ? sectorTitle(sector, $locale) : $t("measure_sectors.unassigned"),
    sectorMarkdown: (sector: MeasureSector) => sectorDescription(sector, $locale),
    sectorIcon: (sector: MeasureSector | null | undefined, dark = false) => {
      const file = (dark ? sector?.icon_dark : null) ?? sector?.icon;
      return file ? `${clientDirectusUrl}/assets/${file}` : undefined;
    },
  };
}
