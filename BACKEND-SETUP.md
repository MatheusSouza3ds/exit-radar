# Backend do Exit Radar — guia de setup (para o Matheus)

O código já está pronto no repositório. Falta só você criar as contas (tudo grátis,
login com GitHub) e colar as chaves. **Uma ação de cada vez**, na ordem. Nenhuma
chave vai para o chat — chave só entra no painel da Vercel/Supabase.

Arquitetura: **Supabase** (login + banco) + **Vercel** (site + API + cron) +
**Telegram** (alertas). Checkout (Stripe/Asaas) entra depois; o gancho já existe
(`api/checkout.js` responde honestamente "ainda não abriu").

---

## Passo 1 — Supabase (login + banco) · ~5 min

1. Entre em **supabase.com** → **Start your project** → login com **GitHub**.
2. **New project**: nome `exit-radar`, senha do banco forte (guarde no seu
   gerenciador — ela não vai para o Fred nem para o chat), região mais perto
   (South America / São Paulo, se aparecer). Plano **Free**.
3. No projeto, menu **SQL Editor** → **New query** → cole todo o conteúdo de
   `supabase/schema.sql` deste repositório → **Run**. Deve terminar sem erro.
4. Menu **Authentication → URL Configuration**: em **Site URL** coloque a URL
   final do site na Vercel (passo 2; pode voltar aqui depois) e adicione a
   mesma URL em **Redirect URLs** com `/**` no fim
   (ex.: `https://exit-radar.vercel.app/**`). É para onde o magic link volta.
5. Menu **Project Settings → API**: copie três coisas (você vai colar na Vercel
   no passo 2, não mande no chat):
   - **Project URL** → vira `SUPABASE_URL`
   - **anon public key** → vira `SUPABASE_ANON_KEY` (essa é pública, pode ir no site)
   - **service_role key** → vira `SUPABASE_SERVICE_ROLE_KEY` (**secreta**, só na Vercel)

> ⚠️ Limite honesto do free: projeto Supabase grátis **pausa após ~1 semana sem
> uso** e precisa de um clique para acordar. Com o cron de alertas rodando, ele
> recebe uso constante e não deve pausar; se pausar, login/sync param até acordar.

## Passo 2 — Vercel (site + API + cron) · ~5 min

1. Entre em **vercel.com** → login com **GitHub**.
2. **Add New → Project** → importe o repositório **MatheusSouza3ds/exit-radar**.
   Framework Preset: **Other**. Build Command: vazio. Output: raiz.
3. Antes de deployar (ou depois, em **Settings → Environment Variables**),
   adicione as variáveis (nomes exatos; valores dos passos 1 e 3):

   | Variável | Valor |
   |---|---|
   | `SUPABASE_URL` | Project URL do Supabase |
   | `SUPABASE_ANON_KEY` | anon public key |
   | `SUPABASE_SERVICE_ROLE_KEY` | service_role key (secreta) |
   | `CRON_SECRET` | invente uma senha longa aleatória |
   | `TELEGRAM_BOT_TOKEN` | do passo 3 |
   | `TELEGRAM_BOT_USERNAME` | nome do bot, sem @ (ex.: `ExitRadarAlertsBot`) |
   | `TELEGRAM_WEBHOOK_SECRET` | invente outra senha longa aleatória |

4. **Deploy**. Anote a URL final (ex.: `https://exit-radar.vercel.app`) e volte
   ao passo 1.4 para colocar essa URL no Supabase.
5. Avise o Fred da URL: ele preenche `SUPABASE_URL`/`SUPABASE_ANON_KEY` no
   `tracker.html` (constantes no topo do script) e publica — aí o card
   "Account & 24/7 alerts" liga o login. Sem isso, o site segue 100% grátis
   e local, como hoje no GitHub Pages.

> ⚠️ Limite honesto do cron grátis: na Vercel Hobby, cron roda **no máximo
> 1× por dia** — o `*/5 * * * *` do `vercel.json` pode ser recusado ou
> limitado no deploy. Alternativa grátis que funciona: um pinger externo
> (ex.: cron-job.org, conta grátis) chamando
> `GET https://SUA-URL/api/alerts-run` a cada 5 min com o header
> `Authorization: Bearer SEU_CRON_SECRET`. O endpoint já aceita isso.
> Alerta a cada 5 min é o desenho; não é tempo real de milissegundo.

## Passo 3 — Bot do Telegram · ~3 min

1. No Telegram, fale com **@BotFather** → `/newbot` → nome `Exit Radar Alerts`
   → username terminado em `bot` (ex.: `ExitRadarAlertsBot`).
2. O BotFather devolve o **token** → vira `TELEGRAM_BOT_TOKEN` na Vercel.
   O username (sem @) vira `TELEGRAM_BOT_USERNAME`.
3. Depois do deploy na Vercel, ligue o webhook (uma vez). Peça para o Fred
   rodar, ou rode você trocando os valores:

   ```
   curl "https://api.telegram.org/bot<TOKEN>/setWebhook" \
     -d "url=https://SUA-URL/api/telegram-link" \
     -d "secret_token=<TELEGRAM_WEBHOOK_SECRET>"
   ```

## Passo 4 — Checklist de teste (nesta ordem)

- [ ] Abrir `https://SUA-URL/tracker.html` → card "Account" mostra campo de e-mail.
- [ ] Pedir magic link, clicar no e-mail, voltar logado; plano aparece "free".
- [ ] Adicionar 2 posições; a 3ª abre o paywall (limite imposto também no servidor).
- [ ] Recarregar / abrir em outro aparelho logado: posições sincronizadas.
- [ ] No Supabase, tabela `profiles`: mudar seu `plan` para `trader` na mão
      (teste de fundador) → limite sobe e o botão 🔔 24/7 libera.
- [ ] "Connect Telegram" → tocar o link → bot responde "✅ Telegram linked".
- [ ] Ligar 24/7 numa posição com TP perto do preço → esperar o cron/pinger →
      alerta chega no Telegram; `alerts_log` registra; não repete no tick seguinte.
- [ ] `/api/check?address=...` continua respondendo (checador intacto).

## O que ainda NÃO existe (de propósito)

- **Checkout**: `api/checkout.js` é só o gancho. Stripe/Asaas entra quando você
  abrir a conta no processador; o webhook vai gravar `plan`/`plan_expires_at`
  em `profiles` (colunas já criadas). Até lá, paywall leva para a waitlist.
- **E-mail de alerta** (Resend): opcional depois; Telegram cobre o MVP.
- **Alerta de liquidez secando / unlock / Monitoring Tag**: próxima camada do
  motor; o MVP vigia TP/stop, que é a dor imediata do tracker.
