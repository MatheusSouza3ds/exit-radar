// Exit Radar backend shared logic. Pure functions first (unit-tested),
// network/DB helpers after. No secrets here — env vars only.
import { createClient } from '@supabase/supabase-js';

export const PLAN_LIMITS = { free: 2, trader: 50, hunter: 200 };
export const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

export function planLimit(plan) { return PLAN_LIMITS[plan] ?? PLAN_LIMITS.free; }
export function isPaid(plan) { return plan === 'trader' || plan === 'hunter'; }

// ---- alert evaluation (direction-aware, mirrors tracker.html state()) ----
export function evaluateState(pos, price) {
  if (!(price > 0)) return 'open';
  const tp = Number(pos.tp), sl = Number(pos.sl);
  if (pos.type === 'short') {
    if (tp > 0 && price <= tp) return 'tp';
    if (sl > 0 && price >= sl) return 'sl';
  } else { // long + spot
    if (tp > 0 && price >= tp) return 'tp';
    if (sl > 0 && price <= sl) return 'sl';
  }
  return 'open';
}

// Decide what one cron tick does to one position. Pure => testable.
// Returns { state, fire, armed } — fire once per crossing, re-arm when back inside.
export function alertDecision(pos, price) {
  const state = evaluateState(pos, price);
  if (state === 'open') return { state, fire: false, armed: true };
  if (pos.armed === false) return { state, fire: false, armed: false }; // already fired, no double-fire
  return { state, fire: true, armed: false };
}

export function pnlPct(pos, price) {
  const entry = Number(pos.entry); if (!(entry > 0) || !(price > 0)) return 0;
  const move = price / entry - 1;
  const lev = pos.type === 'spot' ? 1 : Math.max(1, Number(pos.leverage) || 1);
  return (pos.type === 'short' ? -move : move) * lev * 100;
}

// ---- price parsers (fixtures-tested) ----
export function parseDexscreener(json, address) {
  const pairs = (json && json.pairs) || [];
  const mine = pairs.filter(p => p && p.baseToken && p.baseToken.address &&
    p.baseToken.address.toLowerCase() === String(address).toLowerCase());
  const pool = (mine.length ? mine : pairs)
    .slice().sort((a, b) => ((b.liquidity && b.liquidity.usd) || 0) - ((a.liquidity && a.liquidity.usd) || 0));
  if (!pool.length) return null;
  const p = pool[0], price = parseFloat(p.priceUsd);
  if (!(price > 0)) return null;
  return { price, mcap: p.marketCap || p.fdv || null, symbol: p.baseToken && p.baseToken.symbol };
}
export function parseMexc(json) { // spot {symbol,price} or futures {data:{lastPrice}}
  const v = json && (json.price ?? (json.data && json.data.lastPrice));
  const price = parseFloat(v); return price > 0 ? { price, mcap: null } : null;
}
export function parseBinance(json) {
  const price = parseFloat(json && json.price); return price > 0 ? { price, mcap: null } : null;
}
export function parseOkx(json) {
  const row = json && json.data && json.data[0];
  const price = parseFloat(row && row.last); return price > 0 ? { price, mcap: null } : null;
}

export function priceUrl(pos) {
  const pair = String(pos.pair || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (pos.source_type === 'dex' && pos.address)
    return { url: 'https://api.dexscreener.com/latest/dex/tokens/' + encodeURIComponent(pos.address), parse: j => parseDexscreener(j, pos.address) };
  if (pos.source_type === 'cex' && pair) {
    if (pos.exchange === 'binance')
      return { url: 'https://api.binance.com/api/v3/ticker/price?symbol=' + pair, parse: parseBinance };
    if (pos.exchange === 'okx')
      return { url: 'https://www.okx.com/api/v5/market/ticker?instId=' + pair.replace(/USDT$/, '-USDT'), parse: parseOkx };
    // MEXC futures ticker (matches tracker venue); pair ESPORTSUSDT -> ESPORTS_USDT
    const fut = pair.replace(/USDT$/, '_USDT');
    return { url: 'https://contract.mexc.com/api/v1/contract/ticker?symbol=' + fut, parse: parseMexc };
  }
  return null; // manual positions have no live source — honest skip
}

export async function fetchPrice(pos, fetchFn = fetch) {
  const spec = priceUrl(pos);
  if (!spec) return { ok: false, error: 'no live source (manual)' };
  try {
    const r = await fetchFn(spec.url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
    if (!r.ok) return { ok: false, error: 'HTTP ' + r.status };
    const parsed = spec.parse(await r.json());
    return parsed ? { ok: true, ...parsed } : { ok: false, error: 'price not found in response' };
  } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
}

// ---- Supabase clients ----
export function serviceClient() {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY env vars');
  return createClient(url, key, { auth: { persistSession: false } });
}
export async function requireUser(req) {
  const auth = req.headers && (req.headers.authorization || req.headers.Authorization);
  const token = auth && auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if (!token) return { error: 'Missing Bearer token', status: 401 };
  const url = process.env.SUPABASE_URL, anon = process.env.SUPABASE_ANON_KEY;
  if (!url || !anon) return { error: 'Server not configured (Supabase env vars)', status: 503 };
  const sb = createClient(url, anon, { auth: { persistSession: false } });
  const { data, error } = await sb.auth.getUser(token);
  if (error || !data || !data.user) return { error: 'Invalid or expired session', status: 401 };
  return { user: data.user };
}
export async function getProfile(sb, userId, email) {
  const { data } = await sb.from('profiles').select('*').eq('id', userId).maybeSingle();
  if (data) return data;
  const { data: created } = await sb.from('profiles')
    .insert({ id: userId, email: email || null }).select('*').single();
  return created || { id: userId, plan: 'free' };
}

// ---- Telegram ----
export async function sendTelegram(chatId, text, fetchFn = fetch) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return { ok: false, error: 'TELEGRAM_BOT_TOKEN not set' };
  if (!chatId) return { ok: false, error: 'user has no telegram_chat_id linked' };
  try {
    const r = await fetchFn('https://api.telegram.org/bot' + token + '/sendMessage', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }),
    });
    const j = await r.json().catch(() => ({}));
    return r.ok && j.ok ? { ok: true } : { ok: false, error: 'Telegram HTTP ' + r.status + ' ' + (j.description || '') };
  } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
}

export function alertText(pos, kind, price) {
  const pct = pnlPct(pos, price).toFixed(1);
  const head = kind === 'tp' ? '🎯 TAKE PROFIT HIT' : '🛑 STOP LOSS HIT';
  return head + '\n<b>$' + pos.symbol + '</b> ' + pos.type +
    (Number(pos.leverage) > 1 ? ' ' + pos.leverage + 'x' : '') +
    '\nPrice: ' + price + ' · Entry: ' + pos.entry +
    '\nPnL on margin: ' + (pct >= 0 ? '+' : '') + pct + '%' +
    (pos.venue ? '\nVenue: ' + pos.venue : '') +
    '\n— Exit Radar (not financial advice)';
}

// ---- position row validation / mapping from tracker shape ----
export function sanitizePosition(input, userId) {
  const num = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };
  const type = ['long', 'short', 'spot'].includes(input.type) ? input.type : 'long';
  const source = ['cex', 'dex', 'manual'].includes(input.sourceType || input.source_type)
    ? (input.sourceType || input.source_type) : 'manual';
  const row = {
    user_id: userId,
    client_id: input.client_id || input.id || null,
    symbol: String(input.symbol || '').replace(/^\$/, '').slice(0, 24).toUpperCase(),
    name: input.name ? String(input.name).slice(0, 80) : null,
    icon: input.icon || input.img || null,
    source_type: source,
    exchange: ['mexc', 'binance', 'okx'].includes(input.exchange) ? input.exchange : null,
    pair: input.pair ? String(input.pair).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 24) : null,
    address: input.address || input.addr || null,
    venue: input.venue ? String(input.venue).slice(0, 60) : null,
    type,
    leverage: type === 'spot' ? 1 : Math.min(125, Math.max(1, Number(input.leverage || input.lev) || 1)),
    entry: num(input.entry),
    size_usd: Math.max(0, Number(input.size_usd ?? input.size) || 0),
    tp: num(input.tp), sl: num(input.sl),
    tp_mcap: num(input.tp_mcap ?? input.tpMc), sl_mcap: num(input.sl_mcap ?? input.slMc),
    current_price: num(input.current_price ?? input.current),
    mcap: num(input.mcap ?? input.mc),
    alerts_24_7: !!(input.alerts_24_7 ?? input.alerts24),
    armed: input.armed !== false,
  };
  if (!row.symbol) return { error: 'symbol required' };
  if (!row.entry) return { error: 'entry price required (> 0)' };
  return { row };
}
