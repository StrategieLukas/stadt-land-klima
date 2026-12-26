<template>
  <private-view :title="$t('agreement.title')">
    <div class="agreement-content">
      <v-progress-circular v-if="loading" indeterminate />
      <v-notice v-if="errorKey" type="danger" role="alert">{{ $t(errorKey) }}</v-notice>
      <template v-if="status">
        <v-notice v-if="status.hasAccepted && (status.terms || status.privacy)" type="success">{{
          $t("consent_accepted_message")
        }}</v-notice>
        <section v-if="status.terms">
          <h2>{{ $t("agreement.terms") }} · {{ status.terms.version }}</h2>
          <!-- eslint-disable-next-line vue/no-v-html -->
          <div class="prose" :lang="status.terms.language || 'de-DE'" v-html="termsHtml" />
        </section>
        <section v-if="status.privacy">
          <h2>{{ $t("privacy_policy.title") }} · {{ status.privacy.version }}</h2>
          <!-- eslint-disable-next-line vue/no-v-html -->
          <div class="prose" :lang="status.privacy.language || 'de-DE'" v-html="privacyHtml" />
        </section>
        <NewsletterPanel v-if="status.hasAccepted" />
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
type ConsentStatus = { hasAccepted: boolean; terms: Agreement | null; privacy: Agreement | null };

const api = useApi();
const markdown = new MarkdownIt({ html: false, linkify: true, breaks: true });
const status = ref<ConsentStatus | null>(null);
const loading = ref(true);
const errorKey = ref("");

function render(text?: string) {
  return DOMPurify.sanitize(markdown.render(text ?? ""), { FORBID_TAGS: ["img", "iframe", "audio", "video"] });
}

const termsHtml = computed(() => render(status.value?.terms?.legal_text));
const privacyHtml = computed(() => render(status.value?.privacy?.legal_text));

onMounted(async () => {
  try {
    const { data } = await api.get<ConsentStatus>("/consent/status");
    status.value = data;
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
