-- Kišobran: prijave za obaveštenje pre kiše. Pristup ima samo funkcija (RLS bez pravila).
create table if not exists public.kisobran_subs (
  id uuid primary key default gen_random_uuid(),
  endpoint text not null unique, p256dh text not null, auth text not null,
  lat numeric(5,2) not null, lon numeric(6,2) not null,      -- 2 decimale = oko 1 km
  tz text not null default 'Europe/Belgrade', night boolean not null default false,
  loc_at timestamptz not null default now(), last_wet timestamptz, last_alert timestamptz,
  checked_at timestamptz, last_ok timestamptz, fails int not null default 0
);
alter table public.kisobran_subs enable row level security;
revoke all on public.kisobran_subs from anon, authenticated;
