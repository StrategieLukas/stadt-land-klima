import { cmsImageUrl } from "~/shared/webImage";
import type { NavigationItem } from "~/types/components/navigation";
import { navigationDestination } from "~/utils/navigationDropdown";

export function useMobileNavigation() {
  const route = useRoute();
  const baseUrl = useRuntimeConfig().public.clientDirectusUrl;
  function navImage(item: NavigationItem) {
    return item.image_id && /^[a-f0-9-]{36}$/i.test(item.image_id)
      ? cmsImageUrl(baseUrl, item.image_id, 720)
      : undefined;
  }
  function isActive(item: NavigationItem) {
    const destination = navigationDestination(item);
    if (destination.type !== "page") return false;
    const path = destination.href.replace(/\/+$/, "") || "/";
    return route.path === path || (path !== "/" && route.path.startsWith(path + "/"));
  }
  function anyChildActive(item: NavigationItem) {
    return item.children?.some(isActive) ?? false;
  }
  return { navImage, isActive, anyChildActive };
}
