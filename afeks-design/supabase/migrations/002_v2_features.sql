-- AFEKS Design v2: tariflar (free/pro/ultra), ulashish, umumiy galereya, login kodlari,
-- klon ovozlar, pay-as-you-go to'lovlar, ichki kredit yechish. 001_init.sql dan keyin ishga tushiring.
-- DIQQAT: bu faylda hech qanday API kalit yo'q. Kalitlar faqat Supabase Vault / Secrets'da.

create extension if not exists pg_net;
create table if not exists public.afeks_private (key text primary key, value text not null);
alter table public.afeks_private enable row level security;
insert into public.afeks_private(key, value) values ('selftest_token', encode(gen_random_bytes(24),'hex')) on conflict (key) do nothing;

create table if not exists public.afeks_signup_log (id bigserial primary key, ip text, email text, created_at timestamptz not null default now());
create index if not exists afeks_signup_log_ip on public.afeks_signup_log(ip, created_at desc);
alter table public.afeks_signup_log enable row level security;

-- Tariflar
alter table public.profiles drop constraint if exists profiles_plan_check;
alter table public.profiles add constraint profiles_plan_check check (plan in ('free','pro','ultra','business'));
alter table public.promo_codes drop constraint if exists promo_codes_plan_check;
alter table public.promo_codes add constraint promo_codes_plan_check check (plan in ('pro','ultra','business'));
alter table public.profiles add column if not exists phone text;

-- Prezentatsiyani ulashish
alter table public.decks add column if not exists public boolean not null default false;
alter table public.decks add column if not exists share_id uuid not null default gen_random_uuid();
create unique index if not exists decks_share_idx on public.decks(share_id);
create or replace function public.afeks_public_deck(p_share uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('title', title, 'data', data, 'created_at', created_at) from public.decks where share_id = p_share and public;
$$;
grant execute on function public.afeks_public_deck(uuid) to anon, authenticated;

-- Umumiy galereya (faqat 'image' turidagi rasmlar; slayd/video rasmlari kirmaydi)
alter table public.generations add column if not exists public boolean not null default false;
create index if not exists generations_public_idx on public.generations(created_at desc) where public;
drop policy if exists "generatsiya: umumiy rasmlar" on public.generations;
create policy "generatsiya: umumiy rasmlar" on public.generations for select to anon, authenticated using (public and status = 'ok' and kind = 'image');
create or replace function public.afeks_set_public(p_id uuid, p_public boolean) returns void
language sql security definer set search_path = public as $$
  update public.generations set public = p_public where id = p_id and user_id = auth.uid() and kind = 'image';
$$;
grant execute on function public.afeks_set_public(uuid, boolean) to authenticated;

-- Login kodlari (email / telefon+Telegram)
create table if not exists public.login_codes (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('email','phone')),
  target text not null,
  code_hash text,
  nonce text unique,
  chat_id bigint,
  attempts integer not null default 0,
  used boolean not null default false,
  ip text,
  expires_at timestamptz not null default now() + interval '10 minutes',
  created_at timestamptz not null default now()
);
create index if not exists login_codes_target_idx on public.login_codes(target, created_at desc);
alter table public.login_codes enable row level security;

-- Klon ovozlar
create table if not exists public.voices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null default 'Mening ovozim',
  audio_url text not null,
  ref_text text not null,
  created_at timestamptz not null default now()
);
alter table public.voices enable row level security;
drop policy if exists "ovoz: egasi" on public.voices;
create policy "ovoz: egasi" on public.voices for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Pay-as-you-go va tarif sotib olish so'rovlari
create table if not exists public.payment_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  package_id text not null,
  title text not null,
  amount_uzs integer not null,
  credits integer not null default 0,
  plan text,
  plan_days integer not null default 0,
  method text,
  receipt_url text,
  note text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note text,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
alter table public.payment_requests enable row level security;
drop policy if exists "to'lov: egasi ko'radi va yaratadi" on public.payment_requests;
drop policy if exists "to'lov: egasi yaratadi" on public.payment_requests;
drop policy if exists "to'lov: admin yangilaydi" on public.payment_requests;
create policy "to'lov: egasi ko'radi va yaratadi" on public.payment_requests for select using (user_id = auth.uid() or public.afeks_is_admin());
create policy "to'lov: egasi yaratadi" on public.payment_requests for insert with check (user_id = auth.uid() and status = 'pending');
create policy "to'lov: admin yangilaydi" on public.payment_requests for update using (public.afeks_is_admin());

create or replace function public.afeks_decide_payment(p_id uuid, p_approve boolean, p_note text default null) returns json
language plpgsql security definer set search_path = public as $$
declare r public.payment_requests; new_exp timestamptz;
begin
  if not public.afeks_is_admin() then raise exception 'not admin'; end if;
  select * into r from public.payment_requests where id = p_id for update;
  if not found or r.status <> 'pending' then return json_build_object('ok', false, 'error', 'So''rov topilmadi yoki allaqachon ko''rib chiqilgan'); end if;
  update public.payment_requests set status = case when p_approve then 'approved' else 'rejected' end, admin_note = p_note, decided_at = now() where id = p_id;
  if p_approve then
    if r.plan is not null and r.plan_days > 0 then
      select greatest(coalesce(plan_expires_at, now()), now()) + make_interval(days => r.plan_days) into new_exp from public.profiles where id = r.user_id;
      update public.profiles set plan = r.plan, plan_expires_at = new_exp, credits = credits + r.credits where id = r.user_id;
    else
      update public.profiles set credits = credits + r.credits where id = r.user_id;
    end if;
  end if;
  return json_build_object('ok', true);
end $$;
grant execute on function public.afeks_decide_payment(uuid, boolean, text) to authenticated;

-- Ichki qadamlar uchun kredit yechish (so'rov limitiga kirmaydi)
create or replace function public.afeks_charge(p_user uuid, p_cost integer) returns json
language plpgsql security definer set search_path = public as $$
declare c int;
begin
  if p_cost <= 0 then return json_build_object('ok', true); end if;
  update public.profiles set credits = credits - p_cost where id = p_user and credits >= p_cost and not banned returning credits into c;
  if not found then return json_build_object('ok', false, 'error', 'Kredit yetarli emas', 'code', 'credits'); end if;
  return json_build_object('ok', true, 'credits', c);
end $$;
revoke all on function public.afeks_charge(uuid, integer) from public, anon, authenticated;

-- Sozlamalar
insert into public.app_settings(key, value) values
('plans', '{"free":{"title":"Free","price":"0 so‘m","models":["afeks-2.5"]},"pro":{"title":"Pro","price":"49 000 so‘m / oy","models":["afeks-2.5","afeks-3.1-pro"]},"ultra":{"title":"Ultra","price":"149 000 so‘m / oy","models":["afeks-2.5","afeks-3.1-pro","afeks-3.5-pro"]}}'),
('topup', '[{"id":"c100","title":"100 kredit","credits":100,"amount_uzs":10000},{"id":"c300","title":"300 kredit","credits":300,"amount_uzs":25000},{"id":"c1000","title":"1000 kredit","credits":1000,"amount_uzs":70000},{"id":"pro30","title":"Pro tarif — 30 kun","credits":600,"plan":"pro","plan_days":30,"amount_uzs":49000},{"id":"ultra30","title":"Ultra tarif — 30 kun","credits":3000,"plan":"ultra","plan_days":30,"amount_uzs":149000}]'),
('payment_info', '"To‘lov rekvizitlari hali kiritilmagan. Admin: Admin → Sozlamalar → payment_info."'),
('clone_url', '""'),
('google_client_id', '""'),
('mail_from', '""')
on conflict (key) do nothing;

update public.app_settings set value = value || '{"ultra":{"per_minute":60,"per_day":3000,"credits_month":3000}}'::jsonb where key = 'limits';
update public.app_settings set value = value || '{"chat_3_1_pro":1,"chat_3_5_pro":2,"slide_image":1,"motion":3,"clone_tts":1,"web_search":1}'::jsonb where key = 'costs';
-- Model zanjirlari Admin → Modellar bo'limida tahrirlanadi (provayder nomlari foydalanuvchiga ko'rsatilmaydi).
