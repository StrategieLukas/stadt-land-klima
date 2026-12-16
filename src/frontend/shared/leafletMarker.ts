import type { DivIcon, Icon } from "leaflet";
import type { Locale } from "./i18n";

/** The popup translation supplies the percent sign. Keep partial progress distinct from both endpoints. */
export function createMapProgressFormatter(locale: Locale) {
  const formatter = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  return (percentage: number) => {
    if (percentage > 0 && percentage < 0.1) return `<${formatter.format(0.1)}`;
    if (percentage > 99.9 && percentage < 100) return `>${formatter.format(99.9)}`;
    return formatter.format(percentage);
  };
}

/** vue-leaflet narrows icon options to image icons, though Leaflet accepts DivIcon too. */
export function leafletMarkerIcon(icon: Icon | DivIcon | null | undefined): Icon | undefined {
  return icon == null ? undefined : (icon as Icon);
}

/** Omit missing icons rather than passing undefined to vue-leaflet. */
export function leafletMarkerProps(icon: Icon | undefined): { icon?: Icon } {
  return icon ? { icon } : {};
}
