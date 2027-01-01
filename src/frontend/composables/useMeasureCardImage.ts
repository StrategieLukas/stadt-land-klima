import { onMounted, onUnmounted, ref, watch, type Ref } from "vue";

// CMS photos share the burst allowance with sector icons and other requests.
// Pace starts (including retries), even after a background tab resumes.
const pending = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
function schedule() {
  if (timer || !pending.size) return;
  timer = setTimeout(() => {
    timer = undefined;
    const next = pending.values().next().value;
    if (next) {
      pending.delete(next);
      next();
    }
    schedule();
  }, 100);
}

export function useMeasureCardImage(frame: Ref<HTMLElement | null>, asset: () => string | null | undefined) {
  const active = ref(false);
  let retried = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let observer: IntersectionObserver | undefined;
  let nearby = false;
  function show() {
    active.value = true;
    observer?.disconnect();
  }
  function queue() {
    if (!nearby || !asset() || active.value || retry) return;
    pending.add(show);
    schedule();
  }
  function cancel() {
    pending.delete(show);
    clearTimeout(retry);
    retry = undefined;
    observer?.disconnect();
  }
  function observe() {
    cancel();
    active.value = false;
    retried = false;
    if (!frame.value || !asset()) return;
    if (typeof IntersectionObserver === "undefined") {
      nearby = true;
      queue();
      return;
    }
    nearby = false;
    observer = new IntersectionObserver(
      (entries) => {
        nearby = entries[entries.length - 1]?.isIntersecting ?? false;
        if (nearby) queue();
        else pending.delete(show);
      },
      { rootMargin: "200px" },
    );
    observer.observe(frame.value);
  }
  function failed() {
    active.value = false;
    if (retried) return;
    retried = true;
    retry = setTimeout(() => {
      retry = undefined;
      queue();
    }, 1200);
  }
  onMounted(() => {
    watch(asset, observe, { immediate: true });
  });
  onUnmounted(cancel);
  return { active, failed };
}
