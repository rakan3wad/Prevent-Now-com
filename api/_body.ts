/* Vercel's own request and response types would mean depending on
   @vercel/node just for a few shapes, so only what the handlers touch is
   described here. */
export type Req = {
  method?: string;
  body?: unknown;
  headers: Record<string, string | string[] | undefined>;
  query?: Record<string, string | string[] | undefined>;
};
export type Res = {
  status: (code: number) => Res;
  json: (body: unknown) => void;
  setHeader: (name: string, value: string) => void;
};

/**
 * The parsed JSON body, `undefined` when it is missing or not JSON, or
 * 'too_large' past `maxBytes`.
 *
 * Vercel parses JSON only when the caller sets that content type, and
 * `navigator.sendBeacon` sends text/plain, so a string body is normal here.
 */
export function readBody(req: Req, maxBytes: number): unknown {
  const raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? null);
  if (Buffer.byteLength(raw, 'utf8') > maxBytes) return 'too_large';
  if (typeof req.body !== 'string') return req.body;
  try {
    return JSON.parse(req.body);
  } catch {
    return undefined;
  }
}
