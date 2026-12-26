<template>
  <div
    v-if="success"
    role="status"
    class="flex items-center gap-2 text-sm font-medium"
    :class="{ 'text-green': !onColor, 'justify-center': variant === 'block' }"
  >
    <Icon icon="mdi:check" class="h-4 w-4 shrink-0" :ariaHidden="true" />
    {{ $t("newsletter.confirmation_sent") }}
  </div>
  <form
    v-else
    class="grid min-w-0 grid-cols-1 gap-2 text-left"
    data-testid="newsletter-form"
    :class="{
      'sm:grid-cols-[minmax(0,1fr)_auto]': variant === 'desktop' || variant === 'block',
      'xs:grid-cols-[minmax(0,1fr)_auto]': variant === 'registration',
    }"
    @submit.prevent="subscribe"
  >
    <input
      v-model="email"
      type="email"
      required
      :readonly="submitting"
      autocomplete="email"
      maxlength="255"
      :aria-label="$t('newsletter.email.placeholder')"
      :placeholder="$t('newsletter.email.placeholder')"
      class="min-w-0 rounded-md px-3 py-2 text-sm focus:ring-2 focus:outline-hidden"
      :class="
        footer
          ? 'bg-white text-black placeholder-gray-600 focus:ring-white'
          : 'border border-gray-300 bg-(--slk-surface) text-(--slk-text) focus:border-green focus:ring-green'
      "
      @focus="start"
      @input="start"
    />
    <div
      v-if="started"
      class="col-span-full grid min-w-0 gap-2 rounded-sm bg-(--slk-surface) p-3 text-sm text-(--slk-text)"
    >
      <template v-if="mathChallenge.token">
        <div>
          <label class="flex flex-wrap items-center gap-2 font-semibold">
            {{ $t("captcha.question", { ":first": mathChallenge.num1, ":second": mathChallenge.num2 }) }}
            <input
              ref="answerInput"
              v-model="mathChallengeAnswer"
              required
              type="text"
              inputmode="numeric"
              pattern="[0-9]+"
              maxlength="3"
              class="w-16 rounded-sm border border-(--slk-border) p-2 focus-visible:outline-2 focus-visible:outline-green"
              @input="mathChallengeError = ''"
            />
          </label>
          <p v-if="mathChallengeError" role="alert" class="mt-1 text-xs text-red-600">{{ mathChallengeError }}</p>
        </div>
        <altcha-widget
          ref="widget"
          challenge="/api/altcha?purpose=newsletter"
          :language="$locale.slice(0, 2)"
          class="block min-w-0"
          @statechange="onVerification"
        />
      </template>
      <div v-else-if="mathChallengeError" role="alert">
        {{ mathChallengeError }}
        <button type="button" class="underline" @click="loadMathChallenge">{{ $t("generic.try_again") }}</button>
      </div>
      <p v-else role="status">{{ $t("captcha.loading") }}</p>
    </div>
    <CanonicalButton
      type="submit"
      :label="submitting ? '…' : $t('newsletter.subscribe')"
      icon-slug="icon_newsletter_click"
      :color="olive ? 'dark-green' : 'green'"
      :class="{
        'sm:col-start-2 sm:row-start-1': variant === 'desktop' || variant === 'block',
        'xs:col-start-2 xs:row-start-1': variant === 'registration',
      }"
      :disabled="submitting || (started && !mathChallenge.token)"
    />
    <p v-if="error" role="alert" class="col-span-full text-xs" :class="onColor ? 'text-white' : 'text-red-600'">
      {{ error }}
    </p>
  </form>
</template>

<script setup lang="ts">
import { Icon } from "@iconify/vue";
import { captchaEventData, captchaWidgetValue, newsletterErrorKey, requestErrorStatus } from "~/shared/requestError";
import type { NewsletterRequest } from "~/shared/contracts/submissions";

const props = defineProps<{
  variant: "mobile" | "desktop" | "registration" | "block";
  initialEmail?: string;
  name?: string;
  listIds?: number[] | undefined;
  olive?: boolean;
  editing?: boolean;
}>();
const { $t } = useNuxtApp();
const footer = computed(() => props.variant === "mobile" || props.variant === "desktop");
const onColor = computed(() => footer.value || props.olive);
const email = ref(props.initialEmail ?? "");
const started = ref(false);
const submitting = ref(false);
const success = ref(false);
const error = ref("");
const answerInput = ref<HTMLInputElement>();
const widget = ref<HTMLElement>();
const proof = ref("");
const { mathChallenge, mathChallengeAnswer, mathChallengeError, loadMathChallenge, validateMathChallenge } =
  useMathChallenge("newsletter");

watch(email, (address) => {
  error.value = "";
  if (!address) {
    mathChallengeAnswer.value = "";
    // Keep the retry for a failed challenge request available.
    if (mathChallenge.value.token) mathChallengeError.value = "";
  }
});

// The footer is on every page. Only fetch challenges when someone interacts.
async function start() {
  if (started.value || props.editing) return;
  started.value = true;
  await loadMathChallenge();
}

function onVerification(event: Event) {
  const { state, payload } = captchaEventData(event);
  proof.value = state === "verified" ? (payload ?? "") : "";
  if (proof.value) error.value = "";
}

async function subscribe() {
  if (props.editing || submitting.value || success.value) return;
  error.value = "";
  if (props.listIds?.length === 0) {
    error.value = $t("newsletter.list.required");
    return;
  }
  if (!started.value) {
    await start();
    await nextTick();
    answerInput.value?.focus();
    return;
  }
  if (!validateMathChallenge()) {
    answerInput.value?.focus();
    return;
  }
  const altcha = proof.value || captchaWidgetValue(widget.value);
  if (!altcha) {
    error.value = $t("captcha.required");
    return;
  }
  submitting.value = true;
  try {
    await $fetch("/api/newsletter-subscribe", {
      method: "POST",
      retry: 0,
      body: {
        email: email.value.trim(),
        name: props.name?.trim() || undefined,
        listIds: props.listIds,
        mathChallenge: { token: mathChallenge.value.token, answer: mathChallengeAnswer.value },
        altcha,
      } satisfies NewsletterRequest,
    });
    success.value = true;
  } catch (err) {
    error.value = requestErrorStatus(err) === 403 ? $t("captcha.required") : $t(newsletterErrorKey(err));
    // The endpoint may have consumed the proof even if the provider failed.
    proof.value = "";
    await loadMathChallenge();
  } finally {
    submitting.value = false;
  }
}
</script>
