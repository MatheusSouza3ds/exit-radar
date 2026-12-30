import { serviceClient } from './_lib.js';
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const email = String(body.email || '').trim().toLowerCase();
  const handle = String(body.handle || '').trim().slice(0, 80) || null;
  const alertWanted = String(body.alert_wanted || '').trim().slice(0, 80) || null;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) {
    return res.status(400).json({ error: 'That email does not look valid.' });
  }
  try {
    const sb = serviceClient();
    const { data: existing } = await sb.from('waitlist').select('id').eq('email', email).maybeSingle();
    if (existing) return res.status(200).json({ ok: true, already: true });
    const { error } = await sb.from('waitlist').insert({ email, handle, alert_wanted: alertWanted });
    if (error) throw error;
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(502).json({ error: 'Could not save signup right now.' });
  }
}
