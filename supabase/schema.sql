-- Exit Radar backend schema (Supabase Postgres)
-- Run once in Supabase Dashboard > SQL Editor. Safe to re-run (idempotent-ish).
-- No secrets in this file.

create extension if not exists pgcrypto;

-- ---------- profiles ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  plan text not null default 'free' check (plan in ('free','trader','hunter')),
  telegram_chat_id bigint,
  telegram_link_code text,
  telegram_link_expires_at timestamptz,
  stripe_customer_id text,          -- checkout hook, filled later by payment webhook
  plan_expires_at timestamptz,      -- checkout hook
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- positions ----------
create table if not exists public.positions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id text,                    -- tracker's local id, for sync de-dupe
  symbol text not null,
  name text,
  icon text,
  source_type text not null default 'manual' check (source_type in ('cex','dex','manual')),
  exchange text check (exchange in ('mexc','binance','okx')),
  pair text,
  address text,
  venue text,
  type text not null default 'long' check (type in ('long','short','spot')),
  leverage numeric not null default 1 check (leverage >= 1 and leverage <= 125),
  entry numeric not null check (entry > 0),
  size_usd numeric not null default 100 check (size_usd >= 0),
  tp numeric check (tp is null or tp > 0),
  sl numeric check (sl is null or sl > 0),
  tp_mcap numeric,
  sl_mcap numeric,
  current_price numeric,
  mcap numeric,
  alerts_24_7 boolean not null default false,
  armed boolean not null default true,
  last_state text not null default 'open' check (last_state in ('open','tp','sl')),
  last_checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, client_id)
);
create index if not exists positions_user_idx on public.positions(user_id);
create index if not exists positions_alerts_idx on public.positions(alerts_24_7, armed) where alerts_24_7;

-- ---------- alerts log ----------
create table if not exists public.alerts_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  position_id uuid references public.positions(id) on delete set null,
  symbol text,
  kind text not null check (kind in ('tp','sl')),
  price numeric,
  channel text not null default 'telegram',
  delivered boolean not null default false,
  detail text,
  created_at timestamptz not null default now()
);
create index if not exists alerts_log_user_idx on public.alerts_log(user_id, created_at desc);

-- ---------- waitlist (optional server-side copy; FormSubmit remains primary) ----------
create table if not exists public.waitlist (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  handle text,
  alert_wanted text,
  created_at timestamptz not null default now()
);

-- ---------- auto-create profile on signup ----------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email)
  on conflict (id) do update set email = excluded.email, updated_at = now();
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- updated_at ----------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();
drop trigger if exists positions_touch on public.positions;
create trigger positions_touch before update on public.positions
  for each row execute function public.touch_updated_at();

-- ---------- RLS: users only own rows; service role bypasses RLS ----------
alter table public.profiles enable row level security;
alter table public.positions enable row level security;
alter table public.alerts_log enable row level security;
alter table public.waitlist enable row level security;

drop policy if exists "own profile read" on public.profiles;
create policy "own profile read" on public.profiles for select using (auth.uid() = id);
-- Note: no user update policy on profiles on purpose: plan/telegram fields are
-- written only by the API (service role), so a user cannot upgrade themselves.

drop policy if exists "own positions all" on public.positions;
create policy "own positions all" on public.positions for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "own alerts read" on public.alerts_log;
create policy "own alerts read" on public.alerts_log for select using (auth.uid() = user_id);

-- waitlist: no anon/user policies = only service role can read/write.
