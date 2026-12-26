import { isNavigationFailure, NavigationFailureType } from "vue-router";
import type { ComponentPublicInstance } from "vue";
import { defineNuxtPlugin } from "#app";
import {
  clientDiagnostic,
  vueOperation,
  type ClientOperation,
  configureClientDiagnostics,
  clientFailureCategory,
  type ClientFailureCategory,
} from "~/shared/securityLog";
import { SECURITY_CLIENT_EVENTS } from "../shared/securityClientEvents";

export default defineNuxtPlugin((app) => {
  const allowed = new Set<string>(SECURITY_CLIENT_EVENTS);
  const sent = new Map<string, number>();
  function report(value: unknown, category?: ClientFailureCategory, operation?: ClientOperation) {
    if (typeof value !== "string" || !allowed.has(value)) return;
    const now = Date.now();
    const key = [value, category, operation].join(":");
    if (now - (sent.get(key) ?? 0) < 60_000) return;
    sent.set(key, now);
    void fetch("/api/security/client-event", {
      method: "POST",
      credentials: "same-origin",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event: value, category, operation }),
    }).catch(() => undefined);
  }
  configureClientDiagnostics(report);
  function reportVue(error: unknown, instance: ComponentPublicInstance | null, info: string) {
    const options = instance?.$options;
    const name = options?.name ?? options?.__name;
    clientDiagnostic("client.vue_failed", "error", clientFailureCategory(error), vueOperation(name, info));
  }
  app.hook("vue:error", reportVue);
  app.hook("app:error", (error) => {
    clientDiagnostic(
      "client.app_failed",
      "error",
      clientFailureCategory(error),
      app.isHydrating ? "hydration" : "application",
    );
  });
  // After hydration Vue normally falls back to printing raw exceptions. Keep its
  // diagnostic sink safe while Nuxt's existing fatal-error navigation stays intact.
  app.hook("app:mounted", () => {
    app.vueApp.config.errorHandler = reportVue;
  });
  window.addEventListener("unhandledrejection", (event) => {
    event.preventDefault();
    if (
      isNavigationFailure(event.reason, NavigationFailureType.cancelled) ||
      isNavigationFailure(event.reason, NavigationFailureType.aborted)
    ) {
      clientDiagnostic("client.promise_unhandled", "info", "navigation_cancelled", "navigation");
      return;
    }
    clientDiagnostic("client.promise_unhandled", "error", clientFailureCategory(event.reason), "async");
  });
  window.addEventListener("error", (event) => {
    event.preventDefault();
    clientDiagnostic("client.runtime_failed", "error", clientFailureCategory(event.error, event.message), "runtime");
  });
});
