<template>
  <div
    :data-wahlcheck-theme="wahlcheckTheme"
    class="elections-flow bg-(--slk-page) text-(--slk-text)"
    :class="{ 'min-h-screen': !embedded }"
  >
    <!-- Header -->
    <div class="border-b border-(--slk-border) bg-(--slk-surface)">
      <div class="mx-auto max-w-6xl px-4 py-4 text-center">
        <h1 class="text-xl font-bold text-stats-dark">{{ $t("elections.wahlcheck.header_title") }}</h1>
        <p v-if="electionData?.election" class="text-sm text-mid-gray">
          {{ electionData.election.descriptor }}
        </p>
      </div>
    </div>

    <!-- Progress Bar -->
    <div id="wahlcheck-progress-bar" class="scroll-mt-0 bg-solid-ff-green-10 py-3">
      <div class="mx-auto max-w-6xl px-4">
        <div class="flex items-center justify-between">
          <div v-for="(step, index) in steps" :key="step.id" class="flex items-center">
            <div class="flex flex-col items-center">
              <div
                class="flex h-10 w-10 items-center justify-center rounded-full font-bold transition-all duration-300"
                :class="{
                  'bg-ff-green text-white': displayStep >= index + 1,
                  'bg-solid-gray-20 text-solid-gray-50': displayStep < index + 1,
                }"
              >
                {{ displayStep > index + 1 ? "✓" : index + 1 }}
              </div>
              <span class="mt-1 text-xs font-medium whitespace-nowrap text-stats-dark">
                {{ step.label }}
              </span>
            </div>
            <div
              v-if="index < steps.length - 1"
              class="mx-2 h-1 flex-1 rounded-full transition-all duration-300"
              :class="{
                'bg-ff-green': displayStep > index + 1,
                'bg-solid-gray-30': displayStep <= index + 1,
              }"
            ></div>
          </div>
        </div>
      </div>
    </div>

    <!-- Main Content -->
    <div class="mx-auto max-w-6xl px-4 py-8">
      <!-- Loading State -->
      <div v-if="pending && !error" class="flex items-center justify-center py-20">
        <div class="flex flex-col items-center gap-4">
          <SlkFlowerSpinner class="h-20 w-20 text-ff-green" />
          <p class="text-mid-gray">{{ $t("elections.loading_data") }}</p>
        </div>
      </div>

      <!-- Error State -->
      <div v-else-if="error" role="alert" class="my-12 border border-red bg-solid-red-10 p-8 text-center text-red">
        <h2 class="mb-4 text-2xl font-bold">{{ $t("generic.loading_error") }}</h2>
        <p class="mb-4">{{ errorMessage }}</p>
        <div class="flex flex-wrap justify-center gap-3">
          <CanonicalButton
            data-testid="wahlcheck-retry"
            :label="$t('generic.try_again')"
            icon-slug="mdi:refresh"
            :color="isLocalzero ? 'yellow' : 'bright-green'"
            text-color="black"
            @click="loadElectionData"
          />
          <CanonicalButton
            :href="overviewHref"
            :label="$t('elections.back_to_wahlcheck_overview')"
            icon-slug="mdi:arrow-left"
            :color="isLocalzero ? 'yellow' : 'dark'"
            variant="outline"
          />
        </div>
      </div>

      <!-- Not Found / Not Public -->
      <div
        v-else-if="!electionData?.election"
        class="my-12 border border-orange bg-solid-orange-10 p-8 text-center text-orange-800"
      >
        <h2 class="mb-4 text-2xl font-bold">{{ $t("elections.no_public_election.title") }}</h2>
        <p class="mb-4">
          {{ $t("elections.no_public_election.description") }}
        </p>
        <CanonicalButton
          :href="overviewHref"
          :label="$t('elections.back_to_wahlcheck_overview')"
          icon-slug="mdi:arrow-left"
          :color="isLocalzero ? 'yellow' : 'dark'"
          variant="outline"
        />
      </div>

      <!-- Steps with transition (Requirement 3) -->
      <Transition name="step-fade" mode="out-in" @before-leave="rememberFocus" @enter="restoreFocus">
        <!-- Step 1: Answer Questions -->
        <ElectionsWahlCheckQuestions
          v-if="displayStep === 1 && electionData"
          :key="1"
          :questions="electionData.questions"
          :election="electionData.election"
          :localteam="electionData.localteam"
          :user-answers="userAnswers"
          :initial-question-index="initialQuestionIndex"
          :initial-skipped="skipped"
          @progress="recordProgress"
          @next="handleQuestionsNext"
          @prev="handlePrev"
        />

        <!-- Step 2: Review Answers & Select Double Weight -->
        <ElectionsWahlCheckSummary
          v-else-if="displayStep === 2 && electionData"
          :key="2"
          :questions="electionData.questions"
          :user-answers="userAnswers"
          :double-weighted-questions="doubleWeightedQuestions"
          :election="electionData.election"
          @next="handleSummaryNext"
          @prev="handlePrev"
          @toggle-double-weight="toggleDoubleWeight"
        />

        <!-- Step 3: View Results -->
        <ElectionsWahlCheckResults
          v-else-if="displayStep === 3 && electionData"
          :key="sharedProfile ? shareVersion : 3"
          :election="electionData.election"
          :candidates="electionData.candidates"
          :questions="electionData.questions"
          :shared="!!sharedProfile"
          :user-answers="sharedProfile?.answers ?? userAnswers"
          :double-weighted-questions="sharedWeights"
          :candidate-answers="electionData.answers"
          @restart="handleRestart"
          @prev="sharedProfile ? closeSharedResult() : handlePrev()"
        />
      </Transition>
    </div>
    <ElectionsWahlCheckFooter
      :date-created="electionData?.election.date_created"
      :class="{ 'sm:hidden': displayStep === 1 && electionData }"
    />
  </div>
</template>

<script setup lang="ts">
import { clientDiagnostic, clientFailure } from "~/shared/securityLog";

import type { WahlcheckCompletionRequest } from "~/shared/contracts/submissions";
import { computed, ref, onMounted, onBeforeUnmount, watch } from "vue";
import { useRoute, useRouter } from "vue-router";

import { routeSlug } from "~/shared/routeValues";
import { checkedWahlcheckState, checkedWahlcheckSession } from "~/shared/contracts/elections";
import type { z } from "zod";
import type { WahlcheckSchema } from "~/shared/contracts/elections";
import type { UserAnswers } from "~/types/components/elections";
const fetchContent = useContentFetch();
withDefaults(defineProps<{ embedded?: boolean }>(), { embedded: false });
const embedScroll = useWahlcheckEmbedScroll();
const { rememberFocus, restoreFocus } = useWahlcheckFocus();

const route = useRoute();
const router = useRouter();
const { isLocalzero, wahlcheckTheme, wahlcheckQuery } = useWahlcheckTheme();
const overviewHref = computed(() => router.resolve({ path: "/elections/wahlcheck", query: wahlcheckQuery.value }).href);
const { $t } = useNuxtApp();
const municipalitySlug = routeSlug(route.params.municipalitySlug);
if (!municipalitySlug) throw createError({ statusCode: 404, statusMessage: "Not found" });

// Step management
const currentStep = ref(1);
const initialQuestionIndex = ref(0);
const skipped = ref<string[]>([]);
const steps = [
  { id: 1, label: $t("elections.wahlcheck.steps.questions") },
  { id: 2, label: $t("elections.wahlcheck.steps.summary") },
  { id: 3, label: $t("elections.wahlcheck.steps.results") },
];

// User data
const userAnswers = ref<UserAnswers>({}); // { questionId: responseValue (0-4) }
const doubleWeightedQuestions = ref(new Set<string>()); // Set of questionIds

// Session storage key
const sessionStorageKey = `wahlcheck_${municipalitySlug}`;
const trackedCompletionIds = new Set<string>();
let completionTrackingPending = false;

function completionStorageKey(electionId: string) {
  return `wahlcheck_completion_tracked_${electionId}`;
}

function wasCompletionTracked(electionId: string) {
  if (trackedCompletionIds.has(electionId)) {
    return true;
  }

  try {
    return sessionStorage.getItem(completionStorageKey(electionId)) === "true";
  } catch {
    return false;
  }
}

function markCompletionTracked(electionId: string) {
  trackedCompletionIds.add(electionId);

  try {
    sessionStorage.setItem(completionStorageKey(electionId), "true");
  } catch {
    // The in-memory guard still prevents duplicates while this page is open.
  }
}

async function trackWahlcheckCompletion() {
  const electionId = electionData.value?.election?.id;
  if (!electionId || completionTrackingPending || wasCompletionTracked(electionId)) {
    return;
  }

  try {
    completionTrackingPending = true;
    await $fetch("/api/wahlcheck-complete", {
      method: "POST",
      body: { electionId } satisfies WahlcheckCompletionRequest,
    });

    markCompletionTracked(electionId);
  } catch {
    clientDiagnostic("app.pages.elections.wahlcheck._municipalitySlug_.trackWahlcheckCompletion.degraded", "warn");
  } finally {
    completionTrackingPending = false;
  }
}

// Load from session storage
function loadFromSessionStorage() {
  try {
    const savedData = sessionStorage.getItem(sessionStorageKey);
    if (savedData) {
      const parsed = checkedWahlcheckSession(
        JSON.parse(savedData),
        electionData.value?.election.id ?? "",
        electionData.value?.questions.map((q) => q.id) ?? [],
      );
      if (parsed) {
        currentStep.value = parsed.step;
        initialQuestionIndex.value = parsed.questionIndex;
        skipped.value = parsed.skipped;
        userAnswers.value = parsed.answers;
        doubleWeightedQuestions.value = new Set(parsed.doubleWeighted);
      }
    }
  } catch (err) {
    clientFailure("app.pages.elections.wahlcheck._municipalitySlug_.loadFromSessionStorage.failed", err);
  }
}

// Visiting a link is read-only. Keep the wizard step and all personal
// progress separate, even when session storage is disabled.
const sharedProfile = ref<ReturnType<typeof checkedWahlcheckState>>(null);
const displayStep = computed(() => (sharedProfile.value ? 3 : currentStep.value));
const sharedWeights = computed(() =>
  sharedProfile.value ? new Set(sharedProfile.value.doubleWeighted) : doubleWeightedQuestions.value,
);
const shareVersion = ref(3);
function closeSharedResult() {
  sharedProfile.value = null;
  scrollToProgress();
}

// Read explicitly shared profiles locally and remove them from the address bar.
function takeSharedResult(): string | null {
  const url = new URL(window.location.href);
  const fragment = new URLSearchParams(url.hash.slice(1));
  const candidates = [...fragment.getAll("share"), ...url.searchParams.getAll("share")];
  if (!candidates.length) return null;
  if (fragment.has("share")) url.hash = "";
  url.searchParams.delete("share");
  window.history.replaceState(window.history.state, "", url);
  return candidates.length === 1 && candidates[0]!.length <= 20_000 ? candidates[0]! : null;
}

function checkForSharedResults(encoded: string | null) {
  if (!encoded) return;
  try {
    const shared = checkedWahlcheckState(
      JSON.parse(decodeURIComponent(atob(encoded))),
      electionData.value?.election.id ?? "",
      electionData.value?.questions.map((question) => question.id) ?? [],
    );
    if (!shared || !Object.keys(shared.answers).length) return;
    sharedProfile.value = shared;
    shareVersion.value++;
  } catch (error) {
    clientFailure("app.pages.elections.wahlcheck._municipalitySlug_.checkForSharedResults.failed", error);
  }
}

// Save to session storage
function saveToSessionStorage() {
  try {
    const dataToSave = {
      electionId: electionData.value?.election.id,
      answers: userAnswers.value,
      step: currentStep.value,
      questions: electionData.value?.questions.map((question) => question.id),
      questionId: electionData.value?.questions[initialQuestionIndex.value]?.id,
      skipped: skipped.value,
      doubleWeighted: Array.from(doubleWeightedQuestions.value),
    };
    sessionStorage.setItem(sessionStorageKey, JSON.stringify(dataToSave));
  } catch (err) {
    clientFailure("app.pages.elections.wahlcheck._municipalitySlug_.saveToSessionStorage.failed", err);
  }
}

// Clear session storage
function clearSessionStorage() {
  try {
    sessionStorage.removeItem(sessionStorageKey);
  } catch (err) {
    clientFailure("app.pages.elections.wahlcheck._municipalitySlug_.clearSessionStorage.failed", err);
  }
}

// Election data
type PublicWahlcheck = z.output<typeof WahlcheckSchema>;
const electionData = ref<
  | (PublicWahlcheck & {
      localteam: PublicWahlcheck["municipality"];
      answers: {
        candidate: string;
        question: string;
        response: 0 | 1 | 2 | 3 | 4 | null;
        explanation: string | null;
      }[];
    })
  | null
>(null);
// Render the public descriptor for crawlers. Restore personal answers only after mounting.
const { data: initialElection } = await useAsyncData(`public-wahlcheck:${municipalitySlug}`, () =>
  fetchContent(`/api/public/wahlcheck/${municipalitySlug}`),
);
const pending = ref(true);
const error = ref(false);
const errorMessage = ref("");

// Keep a scrubbed link in memory across transient failures until its election can be verified.
let sharedResult: string | null = null;
async function loadElectionData() {
  pending.value = true;
  error.value = false;
  errorMessage.value = "";

  try {
    const data = initialElection.value ?? (await fetchContent(`/api/public/wahlcheck/${municipalitySlug}`));

    if (!data) throw createError({ statusCode: 404, statusMessage: "Election not found" });
    electionData.value = {
      ...data,
      election: data.election,
      localteam: data.municipality,
      questions: data.questions || [],
      candidates: data.candidates || [],
      answers:
        data.candidates?.flatMap(
          (c) =>
            c.answers?.map((a) => ({
              candidate: c.id,
              question: a.question,
              response: a.response,
              explanation: a.explanation,
            })) || [],
        ) || [],
    };
    loadFromSessionStorage();
    checkForSharedResults(sharedResult);
    sharedResult = null;
  } catch (err) {
    clientFailure("app.pages.elections.wahlcheck._municipalitySlug_.loadElectionData.failed", err);
    error.value = true;
    errorMessage.value = $t("elections.loading_error.description");
  } finally {
    pending.value = false;
  }
}

function scrollToProgress() {
  if (typeof window === "undefined") return;
  const el = document.getElementById("wahlcheck-progress-bar");
  if (el) {
    const targetTop = el.offsetTop || 0;
    if (embedScroll?.(targetTop)) return;
    if (Math.abs(window.scrollY - targetTop) > 10) {
      window.scrollTo({ top: targetTop });
    }
  } else {
    window.scrollTo({ top: 0 });
  }
}

function recordProgress(answers: UserAnswers, index: number, skippedIds: string[]) {
  if (currentStep.value !== 1) return;
  userAnswers.value = answers;
  initialQuestionIndex.value = index;
  skipped.value = skippedIds;
  for (const id of doubleWeightedQuestions.value) {
    if (answers[id] == null) doubleWeightedQuestions.value.delete(id);
  }
  saveToSessionStorage();
}

// Handle step navigation
function handleQuestionsNext(answers: UserAnswers) {
  userAnswers.value = { ...answers };
  currentStep.value = 2;
  saveToSessionStorage();
  scrollToProgress();
}

function handleSummaryNext() {
  currentStep.value = 3;
  saveToSessionStorage();
  scrollToProgress();
  void trackWahlcheckCompletion();
}

function handlePrev() {
  if (currentStep.value > 1) {
    if (currentStep.value === 2) {
      // Returning to questions: jump to the last question
      const totalQuestions = electionData.value?.questions?.length || 1;
      initialQuestionIndex.value = Math.max(0, totalQuestions - 1);
    }
    currentStep.value--;
    saveToSessionStorage();
    scrollToProgress();
  }
}

function handleRestart() {
  userAnswers.value = {};
  doubleWeightedQuestions.value = new Set();
  initialQuestionIndex.value = 0;
  currentStep.value = 1;
  skipped.value = [];
  clearSessionStorage();
  scrollToProgress();
}

function toggleDoubleWeight(questionId: string) {
  const newSet = new Set(doubleWeightedQuestions.value);
  if (newSet.has(questionId)) {
    newSet.delete(questionId);
  } else {
    newSet.add(questionId);
  }
  doubleWeightedQuestions.value = newSet;
  saveToSessionStorage();
}

// Both the embedded and standalone pages remount the flow for each route path.
function captureSharedResult() {
  const encoded = takeSharedResult();
  if (!encoded) return;
  if (electionData.value) checkForSharedResults(encoded);
  else sharedResult = encoded;
}
onMounted(() => {
  captureSharedResult();
  window.addEventListener("hashchange", captureSharedResult);
  void loadElectionData();
});
onBeforeUnmount(() => {
  window.removeEventListener("hashchange", captureSharedResult);
});
watch(
  () => route.fullPath,
  () => {
    if (route.params.municipalitySlug === municipalitySlug) captureSharedResult();
  },
);

const descriptor = computed(() => (electionData.value ?? initialElection.value)?.election.descriptor);
usePageSeo({
  description: $t("elections.wahlcheck.meta_description"),
  fallbackPath: () => (electionData.value || initialElection.value ? undefined : "/elections/wahlcheck"),
  title: computed(() =>
    descriptor.value
      ? $t("elections.wahlcheck.head_title_for", { ":descriptor": descriptor.value })
      : $t("elections.wahlcheck.title"),
  ),
});
</script>

<style scoped>
/* Phase Transitions */
.step-fade-enter-active,
.step-fade-leave-active {
  transition:
    opacity 0.3s ease,
    transform 0.3s ease;
}

.step-fade-enter-from {
  opacity: 0;
  transform: translateX(30px);
}

.step-fade-leave-to {
  opacity: 0;
  transform: translateX(-30px);
}

@media (prefers-reduced-motion: reduce) {
  .step-fade-enter-active,
  .step-fade-leave-active {
    transition: none;
  }

  .step-fade-enter-from,
  .step-fade-leave-to {
    opacity: 1;
    transform: none;
  }
}

/* Custom scrollbar for the progress bar area */
::-webkit-scrollbar {
  width: 8px;
}

::-webkit-scrollbar-track {
  background: #f1f1f1;
}

::-webkit-scrollbar-thumb {
  background: #afca0b;
  border-radius: 4px;
}

::-webkit-scrollbar-thumb:hover {
  background: #8a9b0a;
}
</style>
