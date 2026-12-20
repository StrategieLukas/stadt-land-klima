<template>
  <!-- Social Media Section -->
  <div class="w-full bg-gray-100">
    <div class="mx-auto max-w-(--breakpoint-xl) py-8 text-center">
      <p class="mb-4">
        {{ $t("generic.social_media.support_by_sharing") }}
      </p>
      <div class="flex items-center justify-center gap-6">
        <a href="https://www.instagram.com/stadt.land.klima/" target="_blank" aria-label="Instagram">
          <img src="~/assets/icons/icon_instagram.svg" alt="Instagram" class="h-12 w-12" />
        </a>
        <a href="https://www.linkedin.com/company/stadt-land-klima/" target="_blank" aria-label="LinkedIn">
          <img src="~/assets/icons/icon_linkedin.svg" alt="LinkedIn" class="h-12 w-12" />
        </a>
      </div>
      <div class="mt-4 flex items-center justify-center gap-6">
        <a href="https://whatsapp.com/channel/0029Vb8RAti2v1Ix7Yz7OM0a" target="_blank" aria-label="WhatsApp">
          <img src="~/assets/icons/icon_whatsapp.svg" alt="WhatsApp" class="h-12 w-12" />
        </a>
        <a href="https://t.me/slkinfo" target="_blank" aria-label="Telegram">
          <img src="~/assets/icons/icon_telegram.svg" alt="Telegram" class="h-12 w-12" />
        </a>
        <a
          href="https://signal.group/#CjQKIPtaXcn_-6q29ufg9BBFvz0figXXqFc1H-1CddW5rkjUEhCWGjAx0p2QVVrDx4zlURBA"
          target="_blank"
          aria-label="Signal"
        >
          <img src="~/assets/icons/icon_signal.svg" alt="Signal" class="h-12 w-12" />
        </a>
      </div>
    </div>
  </div>

  <!-- Main Footer -->
  <footer class="slk-site-footer relative isolate overflow-hidden bg-olive-green px-4 py-10 text-white xl:px-10">
    <img
      src="~/assets/images/Stadt-Land-Klima-Blume.svg"
      alt=""
      aria-hidden="true"
      class="pointer-events-none absolute top-1/2 left-1/2 z-0 w-full max-w-none -translate-x-1/2 -translate-y-1/2 opacity-[0.08] brightness-0 invert select-none"
    />

    <!-- Newsletter Signup -->
    <div class="relative z-10 mx-auto mb-10 w-full max-w-(--breakpoint-xl)">
      <div class="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-10">
        <div class="max-w-xs shrink-0">
          <h3 class="text-lg font-bold">Newsletter</h3>
          <p class="mt-0.5 text-sm text-rating-4-very-light">{{ $t("newsletter.footer.description") }}</p>
        </div>
        <div class="min-w-0 flex-1">
          <NewsletterSignupForm variant="desktop" />
        </div>
      </div>
    </div>

    <!-- Navigation Links: footer_columns (from navigation_config) -->
    <div v-if="footerColumnsData.length > 0" class="relative z-10 mx-auto mb-10 w-full max-w-(--breakpoint-xl)">
      <div
        class="grid w-full gap-x-12 gap-y-8"
        :style="{ gridTemplateColumns: `repeat(${footerColumnsData.length}, minmax(0, 1fr))` }"
      >
        <nav v-for="col in footerColumnsData" :key="col.id" class="flex flex-col gap-2 text-left">
          <h6 class="footer-title mb-2 flex min-h-12 items-start font-bold text-white opacity-100">
            {{ navTitle(col) }}
          </h6>
          <NavigationDestination
            v-for="link in col.links"
            :key="link.id"
            :item="link"
            class="link text-base link-hover"
            >{{ navLabel(link) }}</NavigationDestination
          >
        </nav>
      </div>
    </div>

    <!-- Condensed organisation details -->
    <div class="relative z-10 mx-auto mb-10 w-full max-w-(--breakpoint-xl)">
      <FooterOrganizationDetails />
    </div>

    <!-- Bottom Section: Logo, Buttons, Copyright -->
    <div class="relative z-10 mx-auto w-full max-w-(--breakpoint-xl) pt-2 pb-4">
      <div class="flex w-full flex-col items-center justify-between gap-6 lg:flex-row">
        <!-- Logo -->
        <div class="shrink-0">
          <NuxtLink to="/">
            <WebsiteLogo class="h-24" />
          </NuxtLink>
        </div>

        <!-- Buttons: Donate + Login -->
        <div class="flex flex-col items-center gap-4 sm:flex-row">
          <DonateButton />
          <LoginButton />
        </div>

        <!-- Copyright + internal login -->
        <div class="text-center text-sm text-rating-4-very-light">
          <FooterCopyright />
          <NuxtLink to="/contact?type=illegal_content" class="mt-1 block underline">
            {{ $t("feedback.type.illegal_content") }}
          </NuxtLink>
          <button
            v-if="!isAuthenticated"
            class="mt-1 text-xs text-rating-4-light transition-colors hover:text-white"
            @click="showLoginModal = true"
          >
            {{ $t("auth.internal_login") }}
          </button>
          <div v-else class="mt-1 flex items-center justify-center gap-2 text-xs text-rating-4-very-light">
            <span>{{ $t("auth.logged_in_as", { ":name": userName }) }}</span>
            <span aria-hidden="true">·</span>
            <button class="transition-colors hover:text-white" @click="handleLogout">{{ $t("auth.logout") }}</button>
          </div>
        </div>
      </div>
    </div>
    <TranslationLegalNote />
  </footer>

  <AuthLoginModal :is-open="showLoginModal" @close="showLoginModal = false" @success="showLoginModal = false" />
</template>

<script setup lang="ts">
import FooterCopyright from "~/components/FooterCopyright.vue";
import WebsiteLogo from "~/components/WebsiteLogo.vue";
import type { PropType } from "vue";
import type { NavigationItem } from "~/types/components/navigation";

import { ref, computed, onMounted } from "vue";
import DonateButton from "~/components/DonateButton.vue";
import LoginButton from "~/components/LoginButton.vue";
import AuthLoginModal from "~/components/AuthLoginModal.vue";
import { useAuth } from "~/composables/useAuth";
import translatedNavigationLabel from "~/shared/translatedNavigationLabel";

const { $translateDynamic, $t } = useNuxtApp();
const { isAuthenticated, user, logout, initialize } = useAuth();
const showLoginModal = ref(false);
const navLabel = (item: NavigationItem) => translatedNavigationLabel(item, $translateDynamic);
const navTitle = (item: NavigationItem) => translatedNavigationLabel(item, $translateDynamic, "title");

const props = defineProps({
  navItems: {
    type: Array as PropType<NavigationItem[] | undefined>,
    default: () => [],
  },
});

// Validated footer_columns data — each column must have an id, title, and links array
const footerColumnsData = computed(() => {
  if (!Array.isArray(props.navItems) || props.navItems.length === 0) return [];
  return props.navItems.filter((col) => col && col.id && Array.isArray(col.links));
});

const userName = computed(() => {
  if (!user.value) return "";
  return user.value.first_name ? `${user.value.first_name} ${user.value.last_name || ""}`.trim() : user.value.email;
});

async function handleLogout() {
  await logout();
}

onMounted(() => {
  void initialize();
});
</script>

<style scoped></style>
