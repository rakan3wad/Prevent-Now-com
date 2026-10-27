/**
 * Server-only check for the dashboard password (imported by api/stats.ts).
 *
 * Both sides are hashed first so timingSafeEqual always compares equal
 * lengths, and the response time says nothing about how close a guess was.
 */
import { createHash, timingSafeEqual } from 'node:crypto';

const digest = (text: string) => createHash('sha256').update(text, 'utf8').digest();

export function passwordMatches(given: unknown, expected: string | undefined): boolean {
  if (!expected || typeof given !== 'string') return false;
  return timingSafeEqual(digest(given), digest(expected));
}
