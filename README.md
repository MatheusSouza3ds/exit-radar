# Exit Radar

**Entering is easy. Can you actually sell?**

Paste a DEX token address + your position size in USD, and Exit Radar estimates
what you would actually get out: exit proceeds, exit slippage, pool liquidity,
market cap/FDV, 24h volume, liquidity/mcap, a 🟢/🟡/🔴 verdict, the max safe
size (largest position under 2% and 5% estimated slippage), a 5-slice exit
estimate, and a shareable verdict text for X.

Built for Matheus / Jose (@Joseh2gq, Tiny Caps Hunter). No wallet connection,
no fake returns, no payment integration yet. Pricing on the page: **US$19/mo
Trader**, **US$29/mo Tiny-cap hunter**, with a real waitlist capture (FormSubmit
AJAX once `WAITLIST_EMAIL` is set and activated; honest local-save + mailto
fallback until then — see "Week 1 setup" below).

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
- Recent checks live in `localStorage`. Waitlist signups POST to FormSubmit
  once configured (placeholder fallback saves locally + offers a mailto).
  Optional GoatCounter analytics (no cookies) is wired but disabled until a
  site code is set; custom events no-op safely while it is off.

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
2. **Waitlist activation** — set `WAITLIST_EMAIL`, click FormSubmit's
   activation link, optionally enable GoatCounter (see "Week 1 setup").
   A server-side store (Vercel KV/Postgres) only becomes necessary with the
   backend phase, after the validation gate.
3. **Payments** — Stripe (global, USD) and/or Asaas (Brazil, Pix/boleto) for
   the US$19/29 plans; gate alerts and CEX checks behind it.
4. **Alerts backend** — scheduled jobs watching watchlist tokens for
   liquidity drops, unlocks and Binance Monitoring Tag / delisting changes,
   delivered by email/Telegram.
5. **CEX book-depth checks** — order-book depth (like the OFC-on-OKX case on
   the page) via public exchange APIs, behind the Tiny-cap hunter plan.
6. **Shareable verdict cards** — generated image per check for X posts.

## Week 1 setup (waitlist + analytics) — what Matheus needs to do

Implemented locally on 2026-12-19 (phase 5a of `PLANO-MONETIZACAO.md`).
Nothing here is published until Matheus approves pushing to GitHub.

### (a) Turn on real waitlist capture — needs Matheus's email + one click

1. Matheus tells Fred which email should receive signups.
2. Fred sets `WAITLIST_EMAIL` at the top of the `<script>` in `index.html`
   (currently the placeholder `REPLACE_WITH_MATHEUS_EMAIL`) and publishes.
3. The first signup POSTs to FormSubmit's AJAX endpoint
   (`https://formsubmit.co/ajax/<email>`); FormSubmit sends an **activation
   email** to that inbox. Matheus clicks the activation link **once**.
   After that, every signup arrives in that inbox as an email with the
   visitor's email, optional Telegram/X handle, and which alert they want
   most. No FormSubmit account/password needed; free tier.
4. Until the placeholder is replaced, the form is honest: it saves the
   signup in the visitor's browser and offers a prefilled `mailto:` draft,
   explicitly saying email capture is not switched on yet. It never claims
   a server received a signup that it didn't. Same honest fallback if
   FormSubmit fails to confirm after activation.

### (b) Analytics (optional, free) — GoatCounter

1. Matheus creates a free account at goatcounter.com and picks a site code
   (e.g. `exitradar` → `exitradar.goatcounter.com`).
2. Fred puts the code in two places in `index.html`: the commented
   GoatCounter `<script>` tag in `<head>` (uncomment it) and the
   `GOATCOUNTER_CODE` constant. Then publish.
3. GoatCounter is privacy-friendly: **no cookies, no personal data, no
   cookie banner needed**. No Google Analytics anywhere.
4. Custom events already wired (they no-op safely while analytics is off):
   `check_run`, `verdict_copied`, `waitlist_submit`, `preset_clicked`.
   Pageviews + referrers (X vs. direct vs. search) come automatically.

### (c) How signups arrive and how to count them for the gate

- Each signup = one email in Matheus's inbox (subject "Exit Radar waitlist
  signup"). Count them weekly; that count is metric 4 of the validation
  gate (100+ signups in ≤4 weeks is one of the three success criteria).
- The "alert wanted most" field tells us which paid feature to build first;
  explicit alert requests in X replies are counted manually (metric 5).
- Visit → signup conversion = waitlist emails ÷ GoatCounter pageviews in
  the same period (gate: ≥5% with 1,000+ visits).
- Keep a simple weekly tally (visits, checks, copies, signups, alert
  requests) as the plan's week-1 loop requires. Fred records; Matheus posts.
