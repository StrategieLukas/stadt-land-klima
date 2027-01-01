<template>
  <Teleport to="body">
    <Transition name="modal">
      <div v-if="isOpen" class="fixed inset-0 z-50 flex items-center justify-center p-4 font-sans" @click.self="close">
        <!-- Backdrop -->
        <div class="slk-modal-backdrop absolute inset-0 bg-black/50" />

        <!-- Modal Content -->
        <div
          class="relative mx-4 w-full max-w-md rounded-lg bg-white p-6 shadow-xl"
          role="dialog"
          aria-modal="true"
          aria-labelledby="login-modal-title"
        >
          <!-- Close Button -->
          <button
            class="absolute top-4 right-4 text-gray-400 transition-colors hover:text-gray-600"
            :aria-label="$t('generic.close')"
            @click="close"
          >
            <svg class="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>

          <!-- Header -->
          <div class="mb-6">
            <h2 id="login-modal-title" class="text-2xl font-bold text-gray-900">
              {{ $t("generic.log_in") }}
            </h2>
          </div>

          <!-- Login Form -->
          <form class="space-y-4" @submit.prevent="handleSubmit">
            <!-- Email Field -->
            <div>
              <label for="login-email" class="mb-1 block text-sm font-medium text-gray-700">
                {{ $t("auth.email") }}
              </label>
              <input
                id="login-email"
                v-model="email"
                type="email"
                required
                autocomplete="email"
                :disabled="isLoading"
                class="w-full rounded-md border border-gray-300 px-3 py-2 text-base shadow-xs focus:border-orange focus:ring-2 focus:ring-orange focus:outline-hidden disabled:cursor-not-allowed disabled:bg-gray-100"
                placeholder="name@example.com"
              />
            </div>

            <!-- Password Field -->
            <div>
              <label for="login-password" class="mb-1 block text-sm font-medium text-gray-700">
                {{ $t("auth.password") }}
              </label>
              <div class="relative">
                <input
                  id="login-password"
                  v-model="password"
                  :type="showPassword ? 'text' : 'password'"
                  required
                  autocomplete="current-password"
                  :disabled="isLoading"
                  class="w-full rounded-md border border-gray-300 px-3 py-2 pr-10 text-base shadow-xs focus:border-orange focus:ring-2 focus:ring-orange focus:outline-hidden disabled:cursor-not-allowed disabled:bg-gray-100"
                  :placeholder="$t('auth.password.placeholder')"
                />
                <button
                  type="button"
                  class="absolute inset-y-0 right-0 flex items-center pr-3 text-gray-400 hover:text-gray-600"
                  :aria-label="showPassword ? $t('auth.password.hide') : $t('auth.password.show')"
                  @click="showPassword = !showPassword"
                >
                  <svg v-if="!showPassword" class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="2"
                      d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                    />
                    <path
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="2"
                      d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
                    />
                  </svg>
                  <svg v-else class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="2"
                      d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21"
                    />
                  </svg>
                </button>
              </div>
            </div>

            <label v-if="requiresOtp" class="block text-sm font-medium text-(--slk-text)">
              {{ $t("auth.otp.label") }}
              <input
                ref="otpInput"
                v-model="otp"
                required
                maxlength="6"
                inputmode="numeric"
                autocomplete="one-time-code"
                class="input mt-1 w-full"
              />
            </label>

            <p v-if="requiresAgreements" role="alert" class="text-sm text-(--slk-text)">
              {{ $t("agreement.editor_required") }}
              <a :href="studioLogin" class="font-semibold underline" target="_blank" rel="noopener noreferrer">{{
                $t("agreement.open_studio")
              }}</a>
            </p>
            <div v-else-if="errorMessage" role="alert" class="rounded-md border border-red-200 bg-red-50 p-3">
              <p class="flex items-center text-sm text-red-600">
                <svg class="mr-2 h-4 w-4 shrink-0" fill="currentColor" viewBox="0 0 20 20">
                  <path
                    fill-rule="evenodd"
                    d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z"
                    clip-rule="evenodd"
                  />
                </svg>
                {{ errorMessage }}
              </p>
            </div>

            <!-- Submit Button -->
            <button
              type="submit"
              :disabled="isLoading || !isFormValid"
              class="hover:bg-orange-dark w-full rounded-md bg-orange px-4 py-2.5 font-semibold text-white transition-colors focus:ring-2 focus:ring-orange focus:ring-offset-2 focus:outline-hidden disabled:cursor-not-allowed disabled:bg-gray-300"
            >
              <span v-if="isLoading" class="flex items-center justify-center gap-1.5">
                <SlkFlowerSpinner :size="16" color="#fbfbfb" />
                {{ $t("auth.login_in_progress") }}
              </span>
              <span v-else>{{ $t("generic.log_in") }}</span>
            </button>
          </form>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import type { AuthUser } from "~/shared/contracts/auth";
import { ref, computed, watch, nextTick } from "vue";
import { useAuth } from "~/composables/useAuth";

const props = defineProps({
  isOpen: {
    type: Boolean as PropType<boolean | undefined>,
    default: false,
  },
});

const emit = defineEmits<{ close: []; success: [user: AuthUser] }>();

const { login, isLoading } = useAuth();
const { $t } = useNuxtApp();

const email = ref("");
const password = ref("");
const showPassword = ref(false);
const errorMessage = ref("");
const studioLogin = (useRuntimeConfig().public.clientDirectusUrl || "/backend").replace(/\/$/, "") + "/admin/login";
const requiresAgreements = ref(false);
const requiresOtp = ref(false);
const otp = ref("");
const otpInput = ref<HTMLInputElement | null>(null);

const isFormValid = computed(() => {
  return email.value.length > 0 && password.value.length > 0 && (!requiresOtp.value || /^\d{6}$/.test(otp.value));
});

// Challenges and server notices belong to the attempted account.
watch(email, (address) => {
  errorMessage.value = "";
  requiresAgreements.value = false;
  requiresOtp.value = false;
  otp.value = "";
  if (!address) {
    password.value = "";
    showPassword.value = false;
  }
});

watch(
  () => props.isOpen,
  (newValue) => {
    requiresAgreements.value = false;
    if (newValue) {
      errorMessage.value = "";
    } else {
      password.value = "";
      otp.value = "";
      requiresOtp.value = false;
      showPassword.value = false;
      errorMessage.value = "";
    }
  },
);

async function handleSubmit() {
  if (!isFormValid.value || isLoading.value) return;

  errorMessage.value = "";
  requiresAgreements.value = false;

  try {
    const result = await login({
      email: email.value,
      password: password.value,
      ...(requiresOtp.value ? { otp: otp.value } : {}),
    });

    if (result.success) {
      emit("success", result.user);
      emit("close");
      email.value = "";
      password.value = "";
    }
  } catch (err) {
    const upstream = err instanceof Error ? (err.cause as { data?: { data?: { code?: string } } }) : undefined;
    if (upstream?.data?.data?.code === "AGREEMENTS_REQUIRED") {
      requiresAgreements.value = true;
      password.value = "";
      otp.value = "";
      return;
    }
    if (upstream?.data?.data?.code === "OTP_REQUIRED") {
      errorMessage.value = requiresOtp.value ? $t("auth.otp.invalid") : "";
      requiresOtp.value = true;
      otp.value = "";
      await nextTick();
      otpInput.value?.focus();
      return;
    }
    errorMessage.value = $t("auth.login_failed");
  }
}

function close() {
  emit("close");
}
</script>

<style scoped>
.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.2s ease;
}
.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}
</style>
