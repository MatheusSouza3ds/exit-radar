// /api/telegram-link — bind a user's Telegram chat to their account.
// Flow: signed-in user POSTs here -> gets a one-time code + deep link
// https://t.me/<BOT_USERNAME>?start=<code>. Tapping it sends "/start <code>"
// to the bot; Telegram calls this same URL as webhook (POST, no auth header,
// optionally X-Telegram-Bot-Api-Secret-Token) and we store telegram_chat_id.
// Setup (BotFather + setWebhook) is documented in BACKEND-SETUP.md.
import { randomBytes } from 'node:crypto';
import { requireUser, serviceClient, getProfile, sendTelegram } from './_lib.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  let sb;
  try { sb = serviceClient(); } catch (e) { return res.status(503).json({ error: e.message }); }
  const body = req.body || {};

  // --- Telegram webhook update (has message.chat.id) ---
  if (body.message && body.message.chat) {
    const expected = process.env.TELEGRAM_WEBHOOK_SECRET;
    if (expected && req.headers['x-telegram-bot-api-secret-token'] !== expected)
      return res.status(401).json({ error: 'Bad webhook secret' });
    const chatId = body.message.chat.id;
    const text = String(body.message.text || '').trim();
    const m = text.match(/^\/start\s+([A-Za-z0-9_-]{6,32})$/);
    if (!m) {
      await sendTelegram(chatId, '👋 Exit Radar bot. Link your account from the tracker page (Account → Connect Telegram) to receive 24/7 TP/stop alerts here.');
      return res.status(200).json({ ok: true });
    }
    const { data: profile } = await sb.from('profiles').select('*')
      .eq('telegram_link_code', m[1]).maybeSingle();
    if (!profile || (profile.telegram_link_expires_at && new Date(profile.telegram_link_expires_at) < new Date())) {
      await sendTelegram(chatId, '⚠️ That link code is invalid or expired. Generate a new one in the tracker and tap it again.');
      return res.status(200).json({ ok: true });
    }
    await sb.from('profiles').update({
      telegram_chat_id: chatId, telegram_link_code: null, telegram_link_expires_at: null,
    }).eq('id', profile.id);
    await sendTelegram(chatId, '✅ Telegram linked to Exit Radar. 24/7 alerts for your positions will land here.');
    return res.status(200).json({ ok: true, linked: true });
  }

  // --- Signed-in user requesting a link code ---
  const auth = await requireUser(req);
  if (auth.error) return res.status(auth.status).json({ error: auth.error });
  const profile = await getProfile(sb, auth.user.id, auth.user.email);
  if (profile.telegram_chat_id && !body.relink)
    return res.status(200).json({ linked: true });
  const code = randomBytes(9).toString('base64url');
  const expires = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  const { error } = await sb.from('profiles')
    .update({ telegram_link_code: code, telegram_link_expires_at: expires }).eq('id', auth.user.id);
  if (error) return res.status(500).json({ error: error.message });
  const bot = process.env.TELEGRAM_BOT_USERNAME || 'YOUR_BOT_USERNAME';
  return res.status(200).json({
    linked: false, code, expiresAt: expires,
    deepLink: 'https://t.me/' + bot + '?start=' + code,
  });
}
