type UmamiPayload = Record<string, string | number | boolean>;

declare global {
  interface Window {
    umami?: {
      track: (event: string, data?: UmamiPayload) => void;
    };
  }
}

/**
 * Send a custom event to Umami.
 *
 * The tracker is a deferred CDN script, so `window.umami` may simply not be
 * there: blocked by an ad blocker, still downloading, or offline. Analytics
 * must never interfere with the screening flow, so every failure is swallowed.
 *
 * Never pass health answers or anything identifying — event names and coarse
 * counts only.
 */
export function track(event: string, data?: UmamiPayload): void {
  try {
    window.umami?.track(event, data);
  } catch (error) {
    console.debug('Analytics unavailable:', error);
  }
}
