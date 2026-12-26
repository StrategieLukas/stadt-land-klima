<template>
  <div class="w-full py-8">
    <header class="mb-10">
      <h1 class="mb-4 font-heading text-4xl font-black text-gray sm:text-6xl">{{ $t("feedback.nav_label") }}</h1>
      <p class="max-w-3xl text-lg leading-relaxed text-gray">{{ $t("contact.hero.description") }}</p>
    </header>
    <div class="mx-auto w-full max-w-xl rounded-sm bg-white p-6 shadow-sm">
      <h2 class="mb-4 font-heading text-2xl font-bold text-gray">{{ $t("feedback.give") }}</h2>

      <!-- Success state -->
      <div v-if="successMessage" class="py-4" role="status">
        <p class="font-semibold text-green">{{ successMessage }}</p>
        <button class="mt-3 text-sm text-light-blue hover:underline" @click="startAnother">
          {{ $t("feedback.form.send_another") }}
        </button>
      </div>

      <form v-else @submit.prevent="submitFeedback">
        <!-- Type -->
        <div class="mb-4">
          <label for="feedback-type" class="mb-1 block font-semibold">{{ $t("feedback.form.type") }}*</label>
          <select
            id="feedback-type"
            v-model="category"
            :disabled="loading"
            class="w-full rounded-sm border p-2"
            :aria-describedby="category === 'localteam' && !teamInquiry ? 'feedback-onboarding-hint' : undefined"
            required
          >
            <option disabled value="">{{ $t("generic.form.please_select") }}</option>
            <option value="legal">{{ $t("feedback.type.legal") }}</option>
            <option value="illegal_content">{{ $t("feedback.type.illegal_content") }}</option>
            <option value="privacy_request">{{ $t("feedback.type.privacy_request") }}</option>
            <option value="bug">{{ $t("feedback.type.bug") }}</option>
            <option value="inaccuracy">{{ $t("feedback.type.inaccuracy") }}</option>
            <option value="suggestion">{{ $t("feedback.type.suggestion") }}</option>
            <option value="cooperation">{{ $t("feedback.type.cooperation") }}</option>
            <option value="press">{{ $t("feedback.type.press") }}</option>
            <option value="localteam">{{ $t("feedback.type.localteam") }}</option>
            <option value="thesis">{{ $t("feedback.type.thesis") }}</option>
            <option value="other">{{ $t("feedback.type.other") }}</option>
          </select>
          <div
            v-if="category === 'localteam' && !teamInquiry"
            id="feedback-onboarding-hint"
            class="slk-badge slk-badge--warning mt-3 alert block"
            role="status"
          >
            <p>{{ $t("feedback.onboarding.registration_hint") }}</p>
            <div class="my-3 flex flex-col items-start gap-3">
              <CanonicalButton
                href="/register_localteam"
                :label="$t('feedback.onboarding.register')"
                color="dark-green"
                icon-slug="mdi:account-group"
              />
              <p>{{ $t("feedback.onboarding.appointment_hint") }}</p>
              <CanonicalButton
                type="button"
                :label="$t('onboarding.book_appointment.short')"
                color="dark-green"
                icon-slug="mdi:calendar-clock"
                @click="showOnboarding = true"
              />
            </div>
            <p>{{ $t("feedback.onboarding.technical_hint") }}</p>
          </div>
        </div>

        <fieldset :disabled="!category || loading" class="min-w-0">
          <!-- Title -->
          <div class="mb-4">
            <label for="feedback-title" class="mb-1 block font-semibold">{{ $t("feedback.form.title") }}*</label>
            <input
              id="feedback-title"
              v-model="form.title"
              type="text"
              maxlength="200"
              class="w-full rounded-sm border p-2"
              required
            />
          </div>

          <p v-if="isPrivacyRequest" class="mb-4">{{ $t("feedback.privacy.instructions") }}</p>

          <div v-if="isNotice" class="mb-4 space-y-3">
            <p>{{ $t("feedback.notice.instructions") }}</p>
            <p>
              {{ $t("feedback.notice.alternative") }}
              <a href="mailto:legal@stadt-land-klima.de" class="break-all underline">legal@stadt-land-klima.de</a>
            </p>
            <label class="block font-semibold">
              {{ $t("feedback.notice.location") }}*
              <input
                v-model="noticeLocation"
                type="url"
                maxlength="2000"
                class="mt-1 w-full rounded-sm border p-2"
                required
              />
            </label>
          </div>

          <!-- Content -->
          <div class="mb-4">
            <label for="feedback-content" class="mb-1 block font-semibold"
              >{{ $t(isNotice ? "feedback.notice.explanation" : "feedback.form.content") }}*</label
            >
            <textarea
              id="feedback-content"
              v-model="form.content"
              class="w-full rounded-sm border p-2"
              rows="4"
              required
            ></textarea>
          </div>

          <label v-if="isNotice" class="mb-4 flex items-start gap-3 text-sm">
            <input v-model="contactException" type="checkbox" class="checkbox mt-0.5 checkbox-sm" />
            <span>{{ $t("feedback.notice.contact_exception") }}</span>
          </label>

          <FeedbackScreenshot v-if="supportsFeedbackScreenshot(category)" :key="category" v-model="screenshot" />

          <!-- Name -->
          <div v-if="!isNotice || !contactException" class="mb-4">
            <label for="feedback-name" class="mb-1 block font-semibold">{{ $t("feedback.form.sender.name") }}*</label>
            <input
              id="feedback-name"
              v-model="form.name"
              type="text"
              autocomplete="name"
              class="w-full rounded-sm border p-2"
              required
            />
          </div>

          <!-- Contact -->
          <div v-if="!isNotice || !contactException" class="mb-4">
            <label for="feedback-email" class="mb-1 block font-semibold"
              >{{ $t("feedback.form.sender.contact") }}*</label
            >
            <input
              id="feedback-email"
              v-model="form.contact"
              type="email"
              autocomplete="email"
              class="w-full rounded-sm border p-2"
              required
            />
          </div>

          <!-- Copy to sender -->
          <label v-if="isNotice" class="mb-4 flex items-start gap-3 text-sm">
            <input v-model="goodFaith" type="checkbox" class="checkbox mt-0.5 checkbox-sm" required />
            <span>{{ $t("feedback.notice.good_faith") }}*</span>
          </label>
          <label v-else-if="!isPrivacyRequest" class="mb-4 flex items-start gap-3 text-sm">
            <input v-model="form.sendCopy" type="checkbox" class="checkbox mt-0.5 border-gray-300 checkbox-sm" />
            <span>{{ $t("feedback.form.send_copy") }}</span>
          </label>
        </fieldset>
        <!-- Math challenge -->
        <div class="mb-4">
          <label class="mb-1 block font-semibold">
            {{ $t("captcha.question", { ":first": mathChallenge.num1, ":second": mathChallenge.num2 }) }}*
          </label>
          <input
            v-model="mathChallengeAnswer"
            type="text"
            inputmode="numeric"
            pattern="[0-9]+"
            class="w-full rounded-sm border p-2"
            required
          />
          <p v-if="mathChallengeError" class="mt-1 text-xs text-red-500">{{ mathChallengeError }}</p>
        </div>

        <!-- Altcha CAPTCHA -->
        <div class="mb-4">
          <ClientOnly>
            <div
              v-if="runtimeConfig.public.captchaDevBypass"
              class="flex h-14 items-center justify-center rounded-sm border border-yellow-200 bg-yellow-50"
            >
              <span class="text-xs text-yellow-600">Dev-Modus: Sicherheitsabfrage übersprungen</span>
            </div>
            <altcha-widget
              v-else
              ref="altchaRef"
              challenge="/api/altcha?purpose=contact"
              hidefooter
              :language="$locale.startsWith('en') ? 'en' : 'de'"
              style="--altcha-border-radius: 4px; width: 100%"
            />
            <template #fallback>
              <div class="flex h-14 items-center justify-center rounded-sm border border-gray-200 bg-gray-50">
                <span class="text-xs text-gray-400">{{ $t("captcha.loading") }}</span>
              </div>
            </template>
          </ClientOnly>
          <p v-if="captchaError" class="mt-1 text-xs text-red-500">{{ captchaError }}</p>
        </div>

        <!-- Error Message -->
        <p v-if="errorMessage" class="mb-3 text-sm text-red-600">{{ errorMessage }}</p>

        <!-- Submit Button -->
        <CanonicalButton
          type="submit"
          :label="$t(loading ? 'feedback.form.submit.loading' : 'feedback.form.submit')"
          icon-slug="mdi:send"
          color="bright-green"
          :disabled="!category || loading"
          :busy="loading"
          class="w-full"
        />
      </form>

      <p class="mt-4 text-xs italic">
        {{ $t("generic.privacy.disclaimer") }}
        <NuxtLink to="/datenschutz" class="underline">{{ $t("privacy_policy.title") }}</NuxtLink>
      </p>
    </div>
    <OnboardingDialog v-model:open="showOnboarding" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import {
  FeedbackRequestSchema,
  FeedbackInputTypeSchema,
  supportsFeedbackScreenshot,
} from "~/shared/contracts/submissions";
import { routeText } from "~/shared/routeValues";
import { captchaEventData, captchaWidgetValue, requestErrorMessage } from "~/shared/requestError";

const { $t, $locale } = useNuxtApp();
const route = useRoute();
const runtimeConfig = useRuntimeConfig();

usePageSeo({ title: ref($t("feedback.nav_label")) });

const showOnboarding = ref(false);

// Keep each confidential draft in memory under its own category. An ordinary
// submission must never inherit a notice, its contact details or a declaration.
const emptyDraft = () => ({ title: "", content: "", name: "", contact: "", sendCopy: false });
const freshDrafts = () => ({
  ordinary: emptyDraft(),
  illegal_content: emptyDraft(),
  privacy_request: emptyDraft(),
  localteam: emptyDraft(),
});
const drafts = ref(freshDrafts());
const selected = ref("");
const teamInquiry = ref(false);
const isNotice = computed(() => selected.value === "illegal_content");
const isPrivacyRequest = computed(() => selected.value === "privacy_request");
const form = computed(() => {
  const type = selected.value;
  return drafts.value[
    type === "illegal_content" || type === "privacy_request" || type === "localteam" ? type : "ordinary"
  ];
});
const screenshot = ref<string>();
const noticeLocation = ref("");
const contactException = ref(false);
const goodFaith = ref(false);
const router = useRouter();
const category = computed({
  get: () => selected.value,
  set(type: string) {
    selectType(type);
    // Drop old prefill parameters so the footer link also works after
    // manually leaving the category that was selected by the URL.
    if (route.query.type !== undefined) void router.replace({ query: type ? { type } : {} });
  },
});

function selectType(type: string) {
  if (selected.value !== type) {
    screenshot.value = undefined;
    contactException.value = false;
    goodFaith.value = false;
  }
  selected.value = type;
  if (isNotice.value || isPrivacyRequest.value) {
    form.value.title ||= isNotice.value ? $t("feedback.type.illegal_content") : $t("feedback.type.privacy_request");
  }
}

function applyContactLink() {
  const raw = routeText(route.query.type, 40);
  const parsed = FeedbackInputTypeSchema.safeParse(raw);
  selectType(parsed.success ? parsed.data : "");
  const municipality = routeText(route.query.municipality, 120);
  const intent = routeText(route.query.intent, 12);
  const join = raw === "localteam_join" || (selected.value === "localteam" && municipality && !intent);
  const title = routeText(route.query.title, 200);
  const content = routeText(route.query.content, 5000);
  if (selected.value === "localteam" && municipality && (intent === "contact" || intent === "update")) {
    teamInquiry.value = true;
    const params = { ":name": municipality };
    form.value.title = $t(
      intent === "update" ? "search.rating.update_contact_title" : "localteam.contact_title",
      params,
    ).slice(0, 200);
    form.value.content = $t(
      intent === "update" ? "search.rating.update_contact_content" : "localteam.contact_content",
      params,
    );
  } else if (join) {
    teamInquiry.value = false;
    form.value.title = (municipality ? `${$t("localteam.join")} – ${municipality}` : $t("localteam.join")).slice(
      0,
      200,
    );
    form.value.content = municipality
      ? $t("localteam.join.contact_content", { ":name": municipality })
      : $t("localteam.join.request");
  }
  if (title) form.value.title = title;
  if (content) form.value.content = content;
  if (isNotice.value && route.query.location) noticeLocation.value = routeText(route.query.location, 2000);
}

applyContactLink();

const { mathChallenge, mathChallengeAnswer, mathChallengeError, loadMathChallenge, validateMathChallenge } =
  useMathChallenge("contact");

// Altcha
const altchaRef = ref(null);
const altchaPayload = ref("");
const captchaError = ref("");

function onAltchaStateChange(e: Event) {
  const { state, payload } = captchaEventData(e);
  if (state === "verified" && payload) {
    altchaPayload.value = payload;
    captchaError.value = "";
  } else if (state === "unverified" || state === "error" || state === "expired") {
    // Only clear on explicit reset states — not on 'verifying' (re-solving after
    // background-tab resume), which would wipe a still-valid captured payload.
    altchaPayload.value = "";
  }
}

onMounted(async () => {
  await loadMathChallenge();
  // In dev, the altcha widget refuses to work over plain HTTP (no isSecureContext).
  // Pre-seed a static bypass payload; the server accepts it when appEnv=development.
  if (runtimeConfig.public.captchaDevBypass) {
    altchaPayload.value = btoa(JSON.stringify({ dev: true }));
    return;
  }
  await nextTick();
  await nextTick();
  const el = document.querySelector("altcha-widget");
  if (el) el.addEventListener("statechange", onAltchaStateChange);
});

onUnmounted(() => {
  const el = document.querySelector("altcha-widget");
  if (el) el.removeEventListener("statechange", onAltchaStateChange);
});

// Status
const loading = ref(false);
const successMessage = ref("");
const errorMessage = ref("");

watch(
  () => route.query,
  () => {
    if (successMessage.value) resetForm();
    errorMessage.value = "";
    applyContactLink();
  },
);

async function submitFeedback() {
  errorMessage.value = "";
  captchaError.value = "";
  mathChallengeError.value = "";

  if (!validateMathChallenge()) return;

  const payload = altchaPayload.value || captchaWidgetValue(document.querySelector("altcha-widget"));
  if (!payload) {
    captchaError.value = $t("captcha.required");
    return;
  }

  loading.value = true;
  try {
    const request = FeedbackRequestSchema.safeParse({
      ...form.value,
      type: selected.value,
      ...(screenshot.value ? { screenshot: screenshot.value } : {}),
      ...(isNotice.value
        ? {
            title: form.value.title || $t("feedback.type.illegal_content"),
            name: contactException.value ? "" : form.value.name,
            contact: contactException.value ? "" : form.value.contact,
            sendCopy: false,
            notice: {
              location: noticeLocation.value,
              contactException: contactException.value,
              goodFaith: goodFaith.value,
            },
          }
        : {}),
      altcha: payload,
      mathChallenge: { token: mathChallenge.value.token, answer: mathChallengeAnswer.value },
    });
    if (!request.success) {
      errorMessage.value = $t("generic.technical_error");
      return;
    }
    const result = await $fetch<{ success: true; reference?: string }>("/api/submit-feedback", {
      method: "POST",
      body: request.data,
    });
    screenshot.value = undefined;
    successMessage.value = result.reference
      ? $t("feedback.notice.received", { ":reference": result.reference })
      : form.value.sendCopy
        ? $t("feedback.form.submit.success_with_copy")
        : $t("feedback.form.submit.success");
  } catch (err) {
    errorMessage.value = requestErrorMessage(err, $t("generic.technical_error"));
  } finally {
    loading.value = false;
  }
}

function startAnother() {
  resetForm();
  if (Object.keys(route.query).length) void router.replace({ query: {} });
}

function resetForm() {
  drafts.value = freshDrafts();
  teamInquiry.value = false;
  selected.value = "";
  screenshot.value = undefined;
  noticeLocation.value = "";
  contactException.value = false;
  goodFaith.value = false;
  altchaPayload.value = "";
  mathChallengeAnswer.value = "";
  mathChallengeError.value = "";
  successMessage.value = "";
  errorMessage.value = "";
  void loadMathChallenge();
}
</script>
