// /api/positions — CRUD for the signed-in user's positions.
// Auth: Supabase JWT in Authorization: Bearer <token>.
// Plan limits enforced here (server), not just in the UI:
//   free = 2 positions, no 24/7 alerts; trader = 50; hunter = 200.
// GET    -> { plan, limit, positions }
// POST   -> create one (body = position)           402 when over limit / paid-only feature
// PUT    -> replace-all sync (body = { positions: [...] }) — tracker cloud sync
// DELETE -> ?id=<uuid or client_id>
import { requireUser, serviceClient, getProfile, planLimit, isPaid, sanitizePosition } from './_lib.js';

export default async function handler(req, res) {
  const auth = await requireUser(req);
  if (auth.error) return res.status(auth.status).json({ error: auth.error });
  let sb;
  try { sb = serviceClient(); } catch (e) { return res.status(503).json({ error: e.message }); }
  const profile = await getProfile(sb, auth.user.id, auth.user.email);
  const limit = planLimit(profile.plan);

  try {
    if (req.method === 'GET') {
      const { data, error } = await sb.from('positions').select('*')
        .eq('user_id', auth.user.id).order('created_at', { ascending: false });
      if (error) throw error;
      return res.status(200).json({ plan: profile.plan, limit, telegramLinked: !!profile.telegram_chat_id, positions: data });
    }

    if (req.method === 'POST') {
      const { row, error: bad } = sanitizePosition(req.body || {}, auth.user.id);
      if (bad) return res.status(400).json({ error: bad });
      if (row.alerts_24_7 && !isPaid(profile.plan))
        return res.status(402).json({ error: '24/7 alerts are a paid feature', plan: profile.plan });
      const { count } = await sb.from('positions').select('id', { count: 'exact', head: true }).eq('user_id', auth.user.id);
      if ((count || 0) >= limit)
        return res.status(402).json({ error: 'Plan limit reached (' + limit + ' positions)', plan: profile.plan, limit });
      const { data, error } = await sb.from('positions').insert(row).select('*').single();
      if (error) throw error;
      return res.status(201).json({ position: data });
    }

    if (req.method === 'PUT') { // full sync from tracker (local = cache, cloud = truth)
      const list = (req.body && req.body.positions) || [];
      if (!Array.isArray(list)) return res.status(400).json({ error: 'positions array required' });
      if (list.length > limit)
        return res.status(402).json({ error: 'Plan limit is ' + limit + ' positions; got ' + list.length, plan: profile.plan, limit });
      const rows = [];
      for (const item of list) {
        const { row, error: bad } = sanitizePosition(item, auth.user.id);
        if (bad) return res.status(400).json({ error: bad + ' (' + (item.symbol || '?') + ')' });
        if (row.alerts_24_7 && !isPaid(profile.plan)) row.alerts_24_7 = false; // silently keep off on free
        rows.push(row);
      }
      const keepIds = rows.map(r => r.client_id).filter(Boolean);
      // delete rows the client no longer has, upsert the rest
      const { data: existing } = await sb.from('positions').select('id,client_id').eq('user_id', auth.user.id);
      const toDelete = (existing || []).filter(e => !keepIds.includes(e.client_id)).map(e => e.id);
      if (toDelete.length) await sb.from('positions').delete().in('id', toDelete);
      let saved = [];
      if (rows.length) {
        const { data, error } = await sb.from('positions')
          .upsert(rows, { onConflict: 'user_id,client_id' }).select('*');
        if (error) throw error;
        saved = data;
      }
      return res.status(200).json({ plan: profile.plan, limit, positions: saved });
    }

    if (req.method === 'DELETE') {
      const id = req.query && req.query.id;
      if (!id) return res.status(400).json({ error: 'Pass ?id=' });
      await sb.from('positions').delete().eq('user_id', auth.user.id).or('id.eq.' + id + ',client_id.eq.' + id);
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    return res.status(500).json({ error: 'Positions API failed: ' + (e.message || e) });
  }
}
