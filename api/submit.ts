/**
 * Stores one completed screening in Turso.
 *
 * The browser cannot write to Turso itself: a Turso token grants full read
 * and write access, so it lives only here. Every field is validated first;
 * see src/utils/records.ts.
 */
import { db } from './_db.js';
import { readBody, type Req, type Res } from './_body.js';
import { validateSubmission, MAX_BODY_BYTES } from '../src/utils/records.js';

export default async function handler(req: Req, res: Res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'method_not_allowed' });
  }

  const body = readBody(req, MAX_BODY_BYTES);
  if (body === 'too_large') return res.status(413).json({ error: 'too_large' });

  const s = validateSubmission(body);
  if (!s) return res.status(400).json({ error: 'invalid_submission' });

  try {
    await db().execute({
      sql: `INSERT INTO screening_submissions (
              device_id, birth_date, birth_date_type, gender, height, weight, bmi,
              is_pregnant, smoking_status, pack_years, years_since_quit,
              risk_factors, recommendations
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        s.device_id, s.birth_date, s.birth_date_type, s.gender, s.height, s.weight, s.bmi,
        s.is_pregnant, s.smoking_status, s.pack_years, s.years_since_quit,
        JSON.stringify(s.risk_factors), JSON.stringify(s.recommendations),
      ],
    });
  } catch (error) {
    console.error('Could not store submission:', error);
    return res.status(500).json({ error: 'store_failed' });
  }

  return res.status(200).json({ ok: true });
}
