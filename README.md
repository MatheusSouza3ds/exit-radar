# Exit Radar

**Entering is easy. Can you actually sell?**

Paste a DEX token address + your position size in USD, and Exit Radar estimates
what you would actually get out: exit proceeds, exit slippage, pool liquidity,
market cap/FDV, 24h volume, liquidity/mcap, a 🟢/🟡/🔴 verdict, the max safe
size (largest position under 2% and 5% estimated slippage), a 5-slice exit
estimate, and a shareable verdict text for X.

Built for Matheus / Jose (@Joseh2gq, Tiny Caps Hunter). No wallet connection,
no fake returns, no payment integration yet. Pricing on the page: **US$19/mo
Trader**, **US$29/mo Tiny-cap hunter**, with an honest waitlist capture (emails
are stored in the visitor's `localStorage` only until a real backend exists —
the page copy says exactly that).

## How it works

- `index.html` — the whole front-end, inline CSS/JS, no build step.
- `api/check.js` — Vercel serverless function. `GET /api/check?address=...`
  proxies Dexscreener's public API server-side (with a browser User-Agent,
  because the API 403s some default HTTP clients) and returns the deepest
  pair for the token, normalized. This is what makes live checks work for
  **any** token once hosted — no browser CORS or preview blocks.
- Front-end fallback chain: `/api/check` → direct Dexscreener fetch from the
  browser → embedded KNEL/Albert snapshots (19/12/2026 19:13 BRT, labeled as
  snapshots). The demo never hard-fails.
- Recent checks and the waitlist live in `localStorage`. Nothing leaves the
  visitor's browser except the token address being checked.

## The model (and its limits)

Constant-product approximation: quote side of the pool ≈ half the reported
liquidity (`H = liquidity/2`), proceeds `= H·pos/(H+pos)`, slippage
`= pos/(H+pos)`, max size for slippage `s` is `s·H/(1−s)`. The 5-slice
estimate assumes arbitrage refills the pool between slices — a best case,
labeled as such in the UI. Real proceeds depend on pool type (concentrated
liquidity differs), fees, MEV, other sellers and timing. Estimates, not
guarantees, and not financial advice.

## Deploy to Vercel

No environment variables. No build command. Framework preset: **Other**.

Reliable path — Vercel CLI from this folder (this is what ships the `api/`
function correctly):

```bash
cd ~/workspace/apps/exit-radar
npx vercel        # first run: link/create the project (needs Matheus's Vercel account)
npx vercel --prod # production deploy
```

Alternative: push this folder to a Git repo and import it in the Vercel
dashboard (root directory = this folder, preset Other, no build command).

⚠️ Drag-and-drop deploys of a folder/zip may **not** include the `api/`
serverless function. If `/api/check` 404s after a drag-and-drop deploy, the
front-end still works via the direct-Dexscreener fallback, but redeploy with
the CLI to get the proxy.

Note: Matheus decided on 2026-12-19 to leave the Vercel signup alone for now.
This folder is deploy-ready whenever he wants it; nothing has been published.

## Next steps (in rough order)

1. **Custom domain** (e.g. exitradar.xyz) pointed at the Vercel project.
2. **Real waitlist backend** — store emails server-side (Vercel KV/Postgres or
   a form service) and only then change the waitlist copy.
3. **Payments** — Stripe (global, USD) and/or Asaas (Brazil, Pix/boleto) for
   the US$19/29 plans; gate alerts and CEX checks behind it.
4. **Alerts backend** — scheduled jobs watching watchlist tokens for
   liquidity drops, unlocks and Binance Monitoring Tag / delisting changes,
   delivered by email/Telegram.
5. **CEX book-depth checks** — order-book depth (like the OFC-on-OKX case on
   the page) via public exchange APIs, behind the Tiny-cap hunter plan.
6. **Shareable verdict cards** — generated image per check for X posts.
