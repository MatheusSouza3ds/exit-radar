// /api/alerts-run — cron tick: check every 24/7-alert position, fire Telegram
// on TP/SL crossing (once per crossing, re-arm when price returns inside).
// Protected by CRON_SECRET: Vercel Cron sends "Authorization: Bearer <CRON_SECRET>"
// automatically when the env var exists; external pingers must send the same header.
// Idempotent: armed flag + last_state in DB make repeat ticks safe.
import { serviceClient, fetchPrice, alertDecision, sendTelegram, alertText, isPaid } from './_lib.js';

const BATCH = 200; // positions per tick; raise/split when user base grows

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return res.status(503).json({ error: 'CRON_SECRET env var not set — refusing to run open' });
  const auth = req.headers && (req.headers.authorization || '');
  if (auth !== 'Bearer ' + secret) return res.status(401).json({ error: 'Unauthorized' });

  let sb;
  try { sb = serviceClient(); } catch (e) { return res.status(503).json({ error: e.message }); }

  const started = Date.now();
  const summary = { checked: 0, fired: 0, delivered: 0, skipped: 0, errors: [] };

  try {
    const { data: positions, error } = await sb.from('positions')
      .select('*, profiles!inner(plan, telegram_chat_id)')
      .eq('alerts_24_7', true)
      .limit(BATCH);
    if (error) throw error;

    // group price fetches by source so 50 users on ESPORTS = 1 request
    const priceCache = new Map();
    const priceFor = async (pos) => {
      const key = pos.source_type + '|' + (pos.exchange || '') + '|' + (pos.pair || pos.address || '');
      if (!priceCache.has(key)) priceCache.set(key, await fetchPrice(pos));
      return priceCache.get(key);
    };

    for (const pos of positions || []) {
      const profile = pos.profiles || {};
      if (!isPaid(profile.plan)) { summary.skipped++; continue; } // plan lapsed: watch stops, data kept
      const got = await priceFor(pos);
      if (!got.ok) { summary.errors.push(pos.symbol + ': ' + got.error); continue; }
      summary.checked++;
      const decision = alertDecision(pos, got.price);
      const patch = {
        current_price: got.price, mcap: got.mcap ?? pos.mcap,
        armed: decision.armed, last_state: decision.state,
        last_checked_at: new Date().toISOString(),
      };
      if (decision.fire) {
        summary.fired++;
        const sent = await sendTelegram(profile.telegram_chat_id, alertText(pos, decision.state, got.price));
        if (sent.ok) summary.delivered++;
        await sb.from('alerts_log').insert({
          user_id: pos.user_id, position_id: pos.id, symbol: pos.symbol,
          kind: decision.state, price: got.price, channel: 'telegram',
          delivered: sent.ok, detail: sent.ok ? null : sent.error,
        });
        // If delivery failed, stay armed so the next tick retries instead of losing the alert.
        if (!sent.ok) patch.armed = true;
      }
      await sb.from('positions').update(patch).eq('id', pos.id);
    }
    return res.status(200).json({ ok: true, ms: Date.now() - started, ...summary });
  } catch (e) {
    return res.status(500).json({ ok: false, error: 'alerts-run failed: ' + (e.message || e), ...summary });
  }
}
