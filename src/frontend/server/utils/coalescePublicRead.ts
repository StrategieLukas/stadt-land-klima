import type { H3Event } from "h3";

/**
 * One pending read per fixed public query, with no cache after settlement.
 * Use only for a checked public DTO independent of caller, query and locale.
 * Headers and translation run per response. Never share editor or preview data.
 */
export function coalescePublicRead<T>(read: (event: H3Event) => Promise<T>) {
  let pending: { result: Promise<T>; owner: H3Event; started: number } | undefined;
  return async (event: H3Event): Promise<T> => {
    const now = performance.now();
    // A stalled connection must not tie all future requests to the same promise.
    if (!pending || now - pending.started >= 5_000) {
      pending = { result: read(event), owner: event, started: now };
    }
    const current = pending;
    try {
      return structuredClone(await current.result);
    } catch (error) {
      if (current.owner.context.publicCmsUnavailable) event.context.publicCmsUnavailable = true;
      throw error;
    } finally {
      if (pending === current) pending = undefined;
    }
  };
}
