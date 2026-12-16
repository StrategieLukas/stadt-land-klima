<template>
  <nav class="drawer-side z-40">
    <label for="page-drawer" class="drawer-overlay" @click="closeDrawer"></label>
    <div class="flex min-h-full w-80 flex-col overflow-y-auto bg-white text-left font-semibold">
      <!-- Search bar -->
      <div class="border-b border-gray-100 px-4 py-3">
        <button
          class="flex h-10 w-full items-center gap-2 rounded-lg bg-gray-50 px-3 text-sm text-gray-400 transition-colors hover:bg-gray-100"
          :aria-label="$t('generic.search')"
          @click="
            openSearch();
            closeDrawer();
          "
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            class="h-4 w-4 shrink-0"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            stroke-width="2"
          >
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              d="M21 21l-4.35-4.35M17 11A6 6 0 1 1 5 11a6 6 0 0 1 12 0z"
            />
          </svg>
          <span>{{ $t("generic.search") }}…</span>
        </button>
      </div>

      <!-- Nav items from navigation_config -->
      <ul v-if="safeNavItems.length > 0" class="flex-1 pt-2 pb-6">
        <li v-for="item in safeNavItems" :key="item.id">
          <!-- Item with children: split row — label navigates, chevron expands -->
          <template v-if="hasChildren(item)">
            <div
              class="flex w-full items-center justify-between border-b border-gray-100 transition-colors hover:bg-gray-50"
              :class="{ 'bg-(--slk-surface-muted)': anyChildActive(item) }"
            >
              <!-- Label: navigates if the item has a link -->
              <NavigationDestination
                :item="item"
                :current="isActive(item) ? 'page' : undefined"
                class="flex min-w-0 flex-1 items-center gap-2 px-5 py-3 text-sm font-semibold"
                :class="isActive(item) || anyChildActive(item) ? 'text-(--slk-text-strong)' : 'text-gray-800'"
                @click="closeDrawer"
              >
                <NavigationLabel :item="item" :image="navImage(item)" />
              </NavigationDestination>
              <!-- Chevron: toggles accordion only -->
              <button
                class="flex h-full w-12 shrink-0 items-center justify-center py-3 text-gray-400 transition-colors hover:text-gray-600"
                :aria-label="expandedId === item.id ? $t('generic.collapse') : $t('generic.expand')"
                @click="toggleExpanded(item.id)"
              >
                <svg
                  class="h-4 w-4 transition-transform duration-200"
                  :class="expandedId === item.id ? 'rotate-180' : ''"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  stroke-width="2"
                >
                  <path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" />
                </svg>
              </button>
            </div>

            <!-- Children -->
            <Transition
              @before-enter="accordionBeforeEnter"
              @enter="accordionEnter"
              @after-enter="accordionAfterEnter"
              @before-leave="accordionBeforeLeave"
              @leave="accordionLeave"
              @after-leave="accordionAfterLeave"
            >
              <div v-if="expandedId === item.id" class="border-b border-gray-100">
                <!-- Image children: 2-column grid -->
                <div v-if="hasImageChildren(item)" class="grid grid-cols-2 gap-2 px-4 py-3">
                  <NavigationDestination
                    v-for="child in childrenWithImages(item)"
                    :key="child.id"
                    :item="child"
                    :current="isActive(child) ? 'page' : undefined"
                    class="relative block h-20 overflow-hidden rounded-lg"
                    :class="{ 'ring-2 ring-(--slk-text-strong)': child.link_type === 'page' && isActive(child) }"
                    @click="closeDrawer"
                  >
                    <img :src="navImage(child)" class="h-full w-full object-cover" alt="" />
                    <div
                      class="slk-nav-image-overlay absolute inset-x-0 bottom-0 bg-linear-to-t from-black/70 to-transparent px-2 pt-4 pb-1.5"
                    >
                      <div
                        class="text-xs leading-snug font-semibold text-white"
                        style="text-shadow: 0 1px 3px rgba(0, 0, 0, 0.5)"
                      >
                        <NavigationLabel :item="child" />
                      </div>
                    </div>
                  </NavigationDestination>
                </div>

                <!-- Text-only children -->
                <template v-for="(child, index) in childrenWithoutImages(item)" :key="child.id">
                  <div v-if="index > 0" class="ml-7 border-t border-gray-100"></div>
                  <NavigationDestination
                    :item="child"
                    :current="isActive(child) ? 'page' : undefined"
                    class="flex flex-col px-7 py-2.5 text-sm transition-colors"
                    :class="{
                      'bg-(--slk-surface-muted) text-(--slk-text-strong)':
                        child.link_type === 'page' && isActive(child),
                      'text-gray-700 hover:bg-gray-50': !(child.link_type === 'page' && isActive(child)),
                    }"
                    @click="closeDrawer"
                  >
                    <span class="flex items-center gap-1.5 leading-snug font-semibold">
                      <svg
                        v-if="child.link_type === 'external'"
                        xmlns="http://www.w3.org/2000/svg"
                        class="h-3 w-3 shrink-0 text-gray-500"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        stroke-width="2"
                      >
                        <path
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
                        />
                      </svg>
                      <NavigationLabel :item="child" />
                    </span>
                    <span v-if="child.description" class="mt-0.5 text-xs leading-snug font-normal text-gray-400">{{
                      navDescription(child)
                    }}</span>
                  </NavigationDestination>
                </template>
              </div>
            </Transition>
          </template>

          <!-- Simple link -->
          <NavigationDestination
            v-else-if="item.link_type !== 'none'"
            :item="item"
            :current="isActive(item) ? 'page' : undefined"
            class="flex w-full items-center gap-2 border-b border-gray-100 px-5 py-3 text-sm font-semibold transition-colors"
            :class="{
              'bg-(--slk-surface-muted) text-(--slk-text-strong)': item.link_type === 'page' && isActive(item),
              'text-gray-800 hover:bg-gray-50': !(item.link_type === 'page' && isActive(item)),
            }"
            @click="closeDrawer"
          >
            <svg
              v-if="item.link_type === 'external'"
              xmlns="http://www.w3.org/2000/svg"
              class="h-3.5 w-3.5 shrink-0 text-gray-500"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              stroke-width="2"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
              />
            </svg>
            <NavigationLabel :item="item" :image="navImage(item)" />
          </NavigationDestination>

          <!-- Label-only (no link, no children) -->
          <span
            v-else
            class="flex w-full items-center gap-2 border-b border-gray-100 px-5 py-3 text-sm font-semibold text-gray-400"
          >
            <NavigationLabel :item="item" :image="navImage(item)" />
          </span>
        </li>
      </ul>

      <!-- Fallback: flat pages list (when navItems is empty) -->
      <ul v-else class="flex-1 py-2">
        <li v-for="page in pages" :key="page.id">
          <NavigationDestination
            :item="{ id: page.id, link_type: 'page', page_slug: page.slug }"
            class="flex items-center gap-2 border-b border-gray-100 px-5 py-3 text-sm font-semibold text-gray-800 transition-colors hover:bg-gray-50"
            @click="closeDrawer"
          >
            <span>→</span> {{ navLabel(page, "name") }}
          </NavigationDestination>
        </li>
      </ul>

      <!-- Bottom: Login + Donate -->
      <div class="flex gap-3 border-t border-gray-100 px-4 pt-5 pb-40">
        <LoginButton class="flex-1" @click="closeDrawer" />
        <DonateButton class="flex-1" @click="closeDrawer" />
      </div>
    </div>
  </nav>
</template>

<script setup lang="ts">
import type { PropType } from "vue";
import type { NavigationPage, NavigationItem } from "~/types/components/navigation";

import { ref, computed } from "vue";
import { useMobileNavigation } from "~/composables/useMobileNavigation";
import { useSearchPalette } from "~/composables/useSearchPalette";
import NavigationLabel from "~/components/NavigationLabel.vue";
import translatedNavigationLabel from "~/shared/translatedNavigationLabel";

const { $translateDynamic, $t } = useNuxtApp();
const { navImage, isActive, anyChildActive } = useMobileNavigation();
const { closeDrawer } = useDrawer();
const { open: openSearch } = useSearchPalette();
const navLabel = (item: NavigationItem, field: "label" | "name" | "title" | "description" = "label") =>
  translatedNavigationLabel(item, $translateDynamic, field);
const navDescription = (item: NavigationItem) => translatedNavigationLabel(item, $translateDynamic, "description");

const props = defineProps({
  pages: { type: Array as PropType<NavigationPage[] | undefined>, default: () => [] },
  navItems: { type: Array as PropType<NavigationItem[] | undefined>, default: () => [] },
});

const safeNavItems = computed(() => (Array.isArray(props.navItems) ? props.navItems : []));

// Accordion
const expandedId = ref<string | number | null>(null);
function toggleExpanded(id: string | number) {
  expandedId.value = expandedId.value === id ? null : id;
}

// Accordion slide animation
function accordionBeforeEnter(el: Element) {
  if (!(el instanceof HTMLElement)) return;
  el.style.overflow = "hidden";
  el.style.maxHeight = "0";
}
function accordionEnter(el: Element, done: () => void) {
  if (!(el instanceof HTMLElement)) {
    done();
    return;
  }
  const height = el.scrollHeight;
  el.getBoundingClientRect(); // force reflow
  el.style.transition = "max-height 0.25s ease";
  el.style.maxHeight = `${height}px`;
  el.addEventListener("transitionend", done, { once: true });
}
function accordionAfterEnter(el: Element) {
  if (!(el instanceof HTMLElement)) return;
  el.style.transition = "";
  el.style.overflow = "";
  el.style.maxHeight = "";
}
function accordionBeforeLeave(el: Element) {
  if (!(el instanceof HTMLElement)) return;
  el.style.maxHeight = `${el.scrollHeight}px`;
  el.style.overflow = "hidden";
}
function accordionLeave(el: Element, done: () => void) {
  if (!(el instanceof HTMLElement)) {
    done();
    return;
  }
  el.getBoundingClientRect(); // force reflow
  el.style.transition = "max-height 0.25s ease";
  el.style.maxHeight = "0";
  el.addEventListener("transitionend", done, { once: true });
}
function accordionAfterLeave(el: Element) {
  if (!(el instanceof HTMLElement)) return;
  el.style.transition = "";
  el.style.overflow = "";
  el.style.maxHeight = "";
}

function hasChildren(item: NavigationItem) {
  return Array.isArray(item.children) && item.children.length > 0;
}

function hasImageChildren(item: NavigationItem) {
  return (item.children || []).some((c) => c.image_id);
}

function childrenWithImages(item: NavigationItem) {
  return (item.children || []).filter((c) => c.image_id);
}

function childrenWithoutImages(item: NavigationItem) {
  return (item.children || []).filter((c) => !c.image_id);
}
</script>
