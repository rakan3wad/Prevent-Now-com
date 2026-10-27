/**
 * Records what visitors do, through our own server functions into Turso.
 *
 * Recording must never slow down or break the site, so nothing here is
 * awaited on the user's path and every failure is swallowed. The only
 * identifier is a random device ID; never pass anything that names a person.
 */
import type { EventDetail, EventName, SubmissionInput } from './records';

const DEVICE_KEY = 'sp_device_id';
let memoryId: string | null = null;

/** A random ID kept in this browser, so repeat visits count as one visitor. */
export function deviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    // Storage blocked (private mode, strict settings): count this tab alone.
    memoryId ??= crypto.randomUUID();
    return memoryId;
  }
}

export function record(name: EventName, detail?: EventDetail): void {
  try {
    const body = JSON.stringify({ device_id: deviceId(), name, path: location.pathname, detail });
    // sendBeacon survives the page closing, which a click on an outbound link often does.
    if (navigator.sendBeacon?.('/api/track', body)) return;
    void fetch('/api/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Recording is never worth an error in front of a visitor.
  }
}

/** Resolves within 3 seconds whatever happens, and never rejects. */
export async function saveSubmission(data: Omit<SubmissionInput, 'device_id'>): Promise<void> {
  const timeout = new Promise<void>(resolve => setTimeout(resolve, 3000));
  const save = fetch('/api/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...data, device_id: deviceId() }),
  }).then(response => {
    if (!response.ok) console.error('Submission not stored:', response.status);
  });
  await Promise.race([save, timeout]).catch(error => console.error('Submission not stored:', error));
}
