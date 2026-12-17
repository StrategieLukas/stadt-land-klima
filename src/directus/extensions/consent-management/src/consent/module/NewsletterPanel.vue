<template>
  <section class="newsletter" aria-labelledby="newsletter-heading" :aria-busy="busy">
    <h2 id="newsletter-heading">{{ $t("agreement.newsletter.title") }}</h2>
    <p>{{ $t("agreement.newsletter_management") }}</p>
    <v-notice v-if="errorKey" type="warning" role="alert">{{ $t(errorKey) }}</v-notice>
    <template v-if="current">
      <v-notice v-if="current.confirmationRequested" type="success" role="status">
        {{ $t("agreement.newsletter.requested") }}
      </v-notice>
      <p role="status">{{ $t(stateLabels[current.state]) }}</p>
      <v-checkbox
        v-if="showCheckbox"
        v-model="optIn"
        :disabled="submitting || busy"
        :label="$t('agreement.newsletter.opt_in')"
      />
      <v-notice v-if="otherPending" type="warning">
        {{ $t("agreement.newsletter.other_pending") }}
      </v-notice>
      <p v-if="current.state === 'pending' && coolingDown">{{ $t("agreement.newsletter.wait") }}</p>
    </template>
    <div class="newsletter-actions">
      <v-button
        v-if="current?.canRequest && !showCheckbox"
        :disabled="busy || submitting || coolingDown"
        :loading="active === 'subscribe' || active === 'resend'"
        @click="sync(current.state === 'pending' ? 'resend' : 'subscribe')"
      >
        {{
          $t(
            current.state === "pending"
              ? "agreement.newsletter.resend"
              : current.state === "unsubscribed"
                ? "agreement.newsletter.resubscribe"
                : "agreement.newsletter.subscribe",
          )
        }}
      </v-button>
      <v-button
        v-if="current?.state === 'subscribed' || current?.state === 'pending'"
        secondary
        :disabled="busy || submitting"
        :loading="active === 'unsubscribe'"
        @click="sync('unsubscribe')"
      >
        {{ $t(current.state === "pending" ? "agreement.newsletter.cancel" : "agreement.newsletter.unsubscribe") }}
      </v-button>
      <v-button
        secondary
        :disabled="busy || submitting || optIn"
        :loading="active === 'status'"
        @click="sync('status')"
      >
        {{ $t("agreement.newsletter.refresh") }}
      </v-button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useApi } from "@directus/extensions-sdk";
import type { NewsletterAction, NewsletterStatus } from "../newsletter";

const props = defineProps<{ accepted: boolean; submitting: boolean }>();
const api = useApi();
const current = ref<NewsletterStatus>();
const active = ref<NewsletterAction | "status">();
const busy = computed(() => !!active.value);
const optIn = ref(false);
const errorKey = ref("");
const coolingDown = ref(false);
let timer: ReturnType<typeof setTimeout>;
const stateLabels = {
  not_subscribed: "agreement.newsletter.not_subscribed",
  pending: "agreement.newsletter.pending",
  subscribed: "agreement.newsletter.subscribed",
  unsubscribed: "agreement.newsletter.unsubscribed",
  blocked: "agreement.newsletter.blocked",
};
const showCheckbox = computed(() => !props.accepted && current.value?.canRequest && current.value.state !== "pending");
const otherPending = computed(
  () => current.value && !current.value.canRequest && !["subscribed", "blocked"].includes(current.value.state),
);

async function sync(action: NewsletterAction | "status") {
  if (busy.value) return;
  active.value = action;
  errorKey.value = "";
  try {
    const { data } =
      action === "status"
        ? await api.get<NewsletterStatus>("/consent/newsletter")
        : await api.post<NewsletterStatus>("/consent/newsletter", { action });
    current.value = data;
    if (!showCheckbox.value) optIn.value = false;
    if (data.confirmationRequested) {
      coolingDown.value = true;
      clearTimeout(timer);
      timer = setTimeout(() => {
        coolingDown.value = false;
      }, 60000);
    }
  } catch (error) {
    // A write may have reached Listmonk. Require a fresh read before retrying.
    current.value = undefined;
    optIn.value = false;
    errorKey.value =
      (error as { response?: { status?: number } })?.response?.status === 429
        ? "agreement.newsletter.wait"
        : "agreement.newsletter.failed";
  } finally {
    active.value = undefined;
  }
}

function refreshPending() {
  if (current.value?.state === "pending" && !props.submitting) void sync("status");
}
onMounted(() => {
  void sync("status");
  window.addEventListener("focus", refreshPending);
});
onUnmounted(() => {
  clearTimeout(timer);
  window.removeEventListener("focus", refreshPending);
});

defineExpose({
  afterAcceptance() {
    if (optIn.value) void sync("subscribe");
    optIn.value = false;
  },
});
</script>

<style scoped>
.newsletter {
  display: grid;
  gap: 12px;
}
.newsletter-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.newsletter-actions :deep(.v-button),
.newsletter-actions :deep(.v-button button),
.newsletter-actions :deep(.v-button .content) {
  max-width: 100%;
  white-space: normal;
}
</style>
