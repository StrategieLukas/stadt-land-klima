/** Carry keyboard focus across a card or step replacement without moving it on initial load or pointer clicks. */
export function useWahlcheckFocus() {
  let previous: Element | null = null;

  function rememberFocus(element: Element) {
    previous = element.closest(".elections-flow")?.querySelector(":focus-visible") ?? null;
  }

  function restoreFocus(element: Element) {
    const source = previous;
    previous = null;
    // A user may already have tabbed away while the previous step was leaving.
    if (!source || (document.activeElement !== source && document.activeElement !== document.body)) return;
    element.querySelector<HTMLElement>("[data-wahlcheck-focus]")?.focus({ preventScroll: true });
  }

  return { rememberFocus, restoreFocus };
}
