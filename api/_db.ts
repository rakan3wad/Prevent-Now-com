/**
 * The one Turso connection the server functions share.
 *
 * The leading underscore keeps Vercel from routing this file as an endpoint.
 * The token grants full read and write access to the database, which is why
 * only server functions ever hold it.
 *
 * Environment (Vercel project settings, not VITE_ prefixed):
 *   TURSO_DATABASE_URL  libsql://<db>.turso.io
 *   TURSO_AUTH_TOKEN    from `turso db tokens create <db>`
 */
import { createClient, type Client } from '@libsql/client';

let client: Client | null = null;

export function db(): Client {
  if (client) return client;
  const url = process.env.TURSO_DATABASE_URL;
  const authToken = process.env.TURSO_AUTH_TOKEN;
  if (!url || !authToken) throw new Error('turso_not_configured');
  client = createClient({ url, authToken });
  return client;
}
