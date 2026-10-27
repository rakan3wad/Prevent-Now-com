/**
 * Raw rows for the stats dashboard, behind the admin password.
 *
 * GET /api/stats?from=<ISO date>   header x-admin-password: <ADMIN_PASSWORD>
 * Without `from`, every row since launch.
 *
 * The browser computes the totals (src/utils/summary.ts) and builds the Excel
 * file from these rows, so only the password holder ever receives them.
 *
 * Environment (Vercel project settings, not VITE_ prefixed):
 *   ADMIN_PASSWORD  long random password for /dashboard-stats
 *   plus TURSO_DATABASE_URL and TURSO_AUTH_TOKEN (see api/_db.ts)
 */
import { db } from './_db.js';
import type { Req, Res } from './_body.js';
import { passwordMatches } from '../src/utils/password.js';

const parseList = (text: unknown) => JSON.parse(String(text ?? '[]'));

export default async function handler(req: Req, res: Res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'method_not_allowed' });
  }
  if (!passwordMatches(req.headers['x-admin-password'], process.env.ADMIN_PASSWORD)) {
    return res.status(401).json({ error: 'unauthorized' });
  }

  const fromParam = req.query?.from;
  let from = '0000';
  if (fromParam !== undefined) {
    if (typeof fromParam !== 'string' || Number.isNaN(Date.parse(fromParam))) {
      return res.status(400).json({ error: 'invalid_from' });
    }
    from = new Date(fromParam).toISOString();
  }

  // shortcut: loads every row in the range, move totals into SQL past ~50k rows
  try {
    const [subs, events] = await db().batch([
      { sql: 'SELECT * FROM screening_submissions WHERE created_at >= ? ORDER BY created_at', args: [from] },
      { sql: 'SELECT created_at, device_id, name, path, detail FROM events WHERE created_at >= ? ORDER BY created_at', args: [from] },
    ], 'read');

    return res.status(200).json({
      submissions: subs.rows.map(row => ({
        ...row,
        risk_factors: parseList(row.risk_factors),
        recommendations: parseList(row.recommendations),
      })),
      events: events.rows.map(row => ({ ...row })),
    });
  } catch (error) {
    console.error('Could not read stats:', error);
    return res.status(500).json({ error: 'read_failed' });
  }
}
