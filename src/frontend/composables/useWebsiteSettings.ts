import { inject, type ComputedRef, type InjectionKey } from "vue";
import type { WebsiteSettings } from "~/shared/contracts/navigation";

export const websiteSettingsKey: InjectionKey<ComputedRef<WebsiteSettings | null>> = Symbol("website-settings");

export function useWebsiteSettings() {
  return inject(websiteSettingsKey, null);
}
