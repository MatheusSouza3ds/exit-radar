const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
export default async function handler(req, res) {
  const address = (req.query && req.query.address ? String(req.query.address) : '').trim();
  if (!address || address.length < 10 || address.length > 100) {
    return res.status(400).json({ error: 'Pass a token address: /api/check?address=...' });
  }
  try {
    const r = await fetch('https://api.dexscreener.com/latest/dex/tokens/' + encodeURIComponent(address), { headers: { 'User-Agent': UA, Accept: 'application/json' } });
    if (!r.ok) return res.status(502).json({ error: 'Dexscreener answered HTTP ' + r.status });
    const j = await r.json();
    const pairs = (j.pairs || []).filter((p) => p && p.baseToken && p.baseToken.address && p.baseToken.address.toLowerCase() === address.toLowerCase()).sort((a, b) => ((b.liquidity && b.liquidity.usd) || 0) - ((a.liquidity && a.liquidity.usd) || 0));
    const all = pairs.length ? pairs : (j.pairs || []).sort((a, b) => ((b.liquidity && b.liquidity.usd) || 0) - ((a.liquidity && a.liquidity.usd) || 0));
    if (!all.length) return res.status(404).json({ error: 'No DEX pair found for that address.' });
    const p = all[0];
    res.setHeader('Cache-Control', 's-maxage=30, stale-while-revalidate=60');
    return res.status(200).json({ source: 'dexscreener-live', checkedAt: new Date().toISOString(), pair: { baseToken: { symbol: p.baseToken && p.baseToken.symbol, name: p.baseToken && p.baseToken.name, address: p.baseToken && p.baseToken.address }, chainId: p.chainId, dexId: p.dexId, pairAddress: p.pairAddress, priceUsd: p.priceUsd, marketCap: p.marketCap || null, fdv: p.fdv || null, liquidity: { usd: (p.liquidity && p.liquidity.usd) || 0 }, volume: { h24: (p.volume && p.volume.h24) || 0, h6: (p.volume && p.volume.h6) || 0, h1: (p.volume && p.volume.h1) || 0 }, priceChange: p.priceChange || {}, url: p.url || null }, pairsFound: all.length });
  } catch (e) {
    return res.status(502).json({ error: 'Could not reach Dexscreener: ' + (e && e.message ? e.message : e) });
  }
}
