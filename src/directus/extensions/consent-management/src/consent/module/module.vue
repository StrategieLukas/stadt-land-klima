<template>
  <private-view :title="$t('agreement.title')">
    <template #actions>
      <v-button v-if="status && !status.hasAccepted" :disabled="!checked" :loading="submitting" @click="acceptTerms">
        <v-icon name="check" />
        {{ $t("accept_and_continue") }}
      </v-button>
    </template>

    <div class="agreement-content">
      <v-progress-circular v-if="loading" indeterminate />
      <v-notice v-if="errorKey" type="danger" role="alert">{{ $t(errorKey) }}</v-notice>
      <template v-if="status">
        <v-notice v-if="status.hasAccepted" type="success">{{ $t("consent_accepted_message") }}</v-notice>
        <section>
          <h2>{{ $t("agreement.terms") }} · {{ status.terms.version }}</h2>
          <!-- eslint-disable-next-line vue/no-v-html -->
          <div class="prose" :lang="status.terms.language || 'de-DE'" v-html="termsHtml" />
          <v-checkbox v-if="!status.hasAccepted" v-model="checked" :label="$t('agreement.accept_terms')" />
        </section>
        <section v-if="status.privacy">
          <h2>{{ $t("privacy_policy.title") }} · {{ status.privacy.version }}</h2>
          <!-- eslint-disable-next-line vue/no-v-html -->
          <div class="prose" :lang="status.privacy.language || 'de-DE'" v-html="privacyHtml" />
        </section>
        <NewsletterPanel ref="newsletter" :accepted="status.hasAccepted" :submitting="submitting" />
      </template>
    </div>
  </private-view>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useApi } from "@directus/extensions-sdk";
import NewsletterPanel from "./NewsletterPanel.vue";
import MarkdownIt from "markdown-it";
import DOMPurify from "dompurify";
import { clientFailure } from "../../../../../../frontend/shared/securityLog";

type Agreement = { id: string; version: string; legal_text: string; language: string | null };
type ConsentStatus = { hasAccepted: boolean; terms: Agreement & { hash: string }; privacy: Agreement | null };

const api = useApi();
const markdown = new MarkdownIt({ html: false, linkify: true, breaks: true });
const status = ref<ConsentStatus | null>(null);
const newsletter = ref<InstanceType<typeof NewsletterPanel>>();
const loading = ref(true);
const submitting = ref(false);
const checked = ref(false);
const errorKey = ref("");

function render(text?: string) {
  return DOMPurify.sanitize(markdown.render(text ?? ""), { FORBID_TAGS: ["img", "iframe", "audio", "video"] });
}

const termsHtml = computed(() => render(status.value?.terms.legal_text));
const privacyHtml = computed(() => render(status.value?.privacy?.legal_text));

async function loadStatus() {
  const { data } = await api.get<ConsentStatus>("/consent/status");
  status.value = data;
  checked.value = false;
}

async function acceptTerms() {
  const terms = status.value?.terms;
  if (!terms || !checked.value || submitting.value) return;
  errorKey.value = "";
  submitting.value = true;
  try {
    await api.post("/consent/accept", { termsId: terms.id, termsHash: terms.hash });
    // Acceptance is already committed. A provider outage must never keep
    // this account from editing, even if the newsletter request times out.
    if (status.value) status.value.hasAccepted = true;
    newsletter.value?.afterAcceptance();
  } catch (error) {
    if ((error as { response?: { status?: number } })?.response?.status === 409) {
      status.value = null;
      errorKey.value = "agreement.changed";
      await loadStatus().catch(() => {
        errorKey.value = "agreement.error";
      });
    } else {
      clientFailure("app.consent-management.consent.module.module.failed", error);
      errorKey.value = "agreement.error";
    }
  } finally {
    submitting.value = false;
  }
}

onMounted(async () => {
  try {
    await loadStatus();
  } catch (error) {
    clientFailure("app.consent-management.consent.module.module.failed", error);
    errorKey.value = "agreement.error";
  } finally {
    loading.value = false;
  }
});
</script>

<style scoped>
.agreement-content {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  overflow-wrap: anywhere;
  gap: 24px;
  max-width: 800px;
  margin: 0 auto;
  padding: 24px;
}

section {
  display: grid;
  gap: 12px;
}
.agreement-content :deep(.v-checkbox) {
  height: auto;
  white-space: normal;
}
.agreement-content :deep(.v-checkbox .label) {
  white-space: normal;
}
</style>
