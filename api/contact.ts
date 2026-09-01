/**
 * Relays the contact form to Telegram.
 *
 * This runs on Vercel rather than in the page for one reason: everything the
 * Vite build can read (any VITE_* variable) is inlined into the public JS
 * bundle, so a bot token kept there is handed to every visitor who opens the
 * site. The token exists only in this function's environment, and the browser
 * never sees it.
 *
 * Environment (Vercel project settings, not VITE_ prefixed):
 *   TELEGRAM_BOT_TOKEN  the token from @BotFather
 *   TELEGRAM_CHAT_ID    the chat the messages are delivered to
 */

/* Vercel's own request and response types would mean depending on
   @vercel/node just for two shapes, so only what this handler touches is
   described here. */
type Req = { method?: string; body?: unknown };
type Res = { status: (code: number) => Res; json: (body: unknown) => void };

const MAX_EMAIL = 254;
/* Telegram refuses a message body over 4096 characters, and the wrapper text
   around the visitor's message needs room of its own. */
const MAX_MESSAGE = 3800;

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export default async function handler(req: Req, res: Res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'method_not_allowed' });
  }

  /* Vercel parses a JSON body for us, but only when the caller sets the
     content type, so a string body is still possible. */
  let body: { email?: unknown; message?: unknown } | null = null;
  if (typeof req.body === 'string') {
    try {
      body = JSON.parse(req.body);
    } catch {
      return res.status(400).json({ error: 'invalid_body' });
    }
  } else if (req.body && typeof req.body === 'object') {
    body = req.body as { email?: unknown; message?: unknown };
  }

  const email = typeof body?.email === 'string' ? body.email.trim() : '';
  const message = typeof body?.message === 'string' ? body.message.trim() : '';

  if (!email || !message) {
    return res.status(400).json({ error: 'missing_fields' });
  }
  if (email.length > MAX_EMAIL || !EMAIL.test(email)) {
    return res.status(400).json({ error: 'invalid_email' });
  }
  if (message.length > MAX_MESSAGE) {
    return res.status(400).json({ error: 'message_too_long' });
  }

  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;

  /* Logged, not returned: the visitor can do nothing about it, and telling the
     public which variable is missing is a hint worth keeping to ourselves. */
  if (!botToken || !chatId) {
    console.error('Contact form: TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID is not set');
    return res.status(500).json({ error: 'not_configured' });
  }

  /* Sent without parse_mode, so nothing a visitor types can be read as
     Telegram markup. */
  const text = `رسالة جديدة من نموذج التواصل\n\nالبريد: ${email}\n\n${message}`;

  let response: Response;
  try {
    response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
    });
  } catch (error) {
    console.error('Could not reach Telegram:', error);
    return res.status(502).json({ error: 'delivery_failed' });
  }

  if (!response.ok) {
    console.error('Telegram refused the message:', response.status, await response.text());
    return res.status(502).json({ error: 'delivery_failed' });
  }

  return res.status(200).json({ ok: true });
}
