<template>
  <!-- Social Media & Onboarding Section -->
  <div class="w-full bg-gray-100">
    <div class="mx-auto max-w-(--breakpoint-xl) py-8 text-center">
      <NuxtLink v-if="shouldDisplayOnboardingLink" to="/mitmachen" class="flex justify-center">
        <img src="~/assets/icons/icon_klimachecker.svg" class="m-4 w-[270px]" :alt="$t('logo.alt')" />
      </NuxtLink>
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
  <footer class="slk-site-footer relative isolate overflow-hidden bg-olive-green p-6 pb-[120px] text-white sm:pb-6">
    <img
      src="~/assets/images/Stadt-Land-Klima-Blume.svg"
      alt=""
      aria-hidden="true"
      class="pointer-events-none absolute top-1/2 left-1/2 z-0 w-full max-w-none -translate-x-1/2 -translate-y-1/2 opacity-[0.08] brightness-0 invert select-none"
    />

    <!-- Newsletter Signup -->
    <div class="relative z-10 mb-8 w-full">
      <h3 class="mb-0.5 text-base font-bold">Newsletter</h3>
      <p class="mb-3 text-sm text-rating-4-very-light">{{ $t("newsletter.footer.description") }}</p>
      <NewsletterSignupForm variant="mobile" />
    </div>

    <!-- Navigation Links: footer_columns -->
    <div v-if="footerColumnsData.length > 0" class="relative z-10 mb-8 w-full">
      <div class="grid grid-cols-1 gap-4 xs:grid-cols-2 xs:gap-6">
        <nav v-for="col in footerColumnsData" :key="col.id" class="flex flex-col gap-2">
          <h6 class="footer-title mb-2 text-sm font-bold text-white opacity-100">
            {{ navTitle(col) }}
          </h6>
          <NavigationDestination
            v-for="link in col.links"
            :key="link.id"
            :item="link"
            class="link text-sm link-hover"
            >{{ navLabel(link) }}</NavigationDestination
          >
        </nav>
      </div>
    </div>

    <!-- Condensed organisation details -->
    <div class="relative z-10 mb-8 w-full">
      <FooterOrganizationDetails />
    </div>

    <!-- Bottom Section: Logo, Buttons, Copyright -->
    <div class="relative z-10 flex w-full flex-col gap-6">
      <div class="flex w-full flex-col items-center gap-4 pt-2 pb-4">
        <!-- Logo -->
        <NuxtLink to="/" class="flex justify-center">
          <WebsiteLogo class="h-16" />
        </NuxtLink>

        <!-- Footer actions -->
        <div class="flex w-full max-w-[180px] flex-col gap-3">
          <DonateButton class="w-full" />
          <LoginButton class="w-full" />
        </div>
      </div>

      <!-- Copyright + internal login -->
      <div class="w-full pb-4 text-center text-xs text-rating-4-very-light">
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

    <AuthLoginModal :is-open="showLoginModal" @close="showLoginModal = false" @success="showLoginModal = false" />
    <TranslationLegalNote />
  </footer>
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
const route = useRoute();
const navLabel = (item: NavigationItem) => translatedNavigationLabel(item, $translateDynamic);
const navTitle = (item: NavigationItem) => translatedNavigationLabel(item, $translateDynamic, "title");

const props = defineProps({
  navItems: {
    type: Array as PropType<NavigationItem[] | undefined>,
    default: () => [],
  },
});

const footerColumnsData = computed(() =>
  Array.isArray(props.navItems) ? props.navItems.filter((col) => col && col.id && Array.isArray(col.links)) : [],
);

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

// Show onboarding link when not on home or mitmachen pages
const shouldDisplayOnboardingLink = computed(() => !(route.path === "/" || route.path.includes("mitmachen")));
</script>

<style scoped></style>
