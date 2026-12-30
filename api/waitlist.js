export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const email = String(body.email || '').trim().toLowerCase();
  const handle = String(body.handle || '').trim().slice(0, 80) || null;
  const alertWanted = String(body.alert_wanted || '').trim().slice(0, 80) || null;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) {
    return res.status(400).json({ error: 'That email does not look valid.' });
  }
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return res.status(503).json({ error: 'Server not configured.' });
  const headers = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
  try {
    const q = await fetch(url + '/rest/v1/waitlist?select=id&email=eq.' + encodeURIComponent(email), { headers });
    if (q.ok) {
      const rows = await q.json();
      if (rows.length) return res.status(200).json({ ok: true, already: true });
    }
    const r = await fetch(url + '/rest/v1/waitlist', {
      method: 'POST',
      headers: { ...headers, Prefer: 'return=minimal' },
      body: JSON.stringify({ email, handle, alert_wanted: alertWanted }),
    });
    if (!r.ok) throw new Error('insert HTTP ' + r.status);
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(502).json({ error: 'Could not save signup right now.' });
  }
}
