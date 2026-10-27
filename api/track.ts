/**
 * Records one visitor event (page view, screening step, click) in Turso.
 *
 * Public by necessity, so every event is validated against a fixed list of
 * names and sizes before it is stored. See src/utils/records.ts.
 */
import { db } from './_db.js';
import { readBody, type Req, type Res } from './_body.js';
import { validateEvent, MAX_BODY_BYTES } from '../src/utils/records.js';

export default async function handler(req: Req, res: Res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'method_not_allowed' });
  }

  const body = readBody(req, MAX_BODY_BYTES);
  if (body === 'too_large') return res.status(413).json({ error: 'too_large' });

  const event = validateEvent(body);
  if (!event) return res.status(400).json({ error: 'invalid_event' });

  try {
    await db().execute({
      sql: 'INSERT INTO events (device_id, name, path, detail) VALUES (?, ?, ?, ?)',
      args: [event.device_id, event.name, event.path, event.detail && JSON.stringify(event.detail)],
    });
  } catch (error) {
    console.error('Could not store event:', error);
    return res.status(500).json({ error: 'store_failed' });
  }

  return res.status(200).json({ ok: true });
}
