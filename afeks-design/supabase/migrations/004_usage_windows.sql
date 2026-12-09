-- AFEKS Design v4 (TZ-04, TZ-05, TZ-30): kreditlar o'rniga har amal turi uchun
-- "so'nggi 6 soat" va "so'nggi 7 kun" sirpanuvchi limitlari, rezerv → yakun/bo'shatish, idempotentlik.

-- Eski kredit holatining o'zgarmas surati (migratsiya dalili, TZ-30.5)
create table if not exists public.credit_snapshot (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  credits integer not null,
  plan text, plan_expires_at timestamptz,
  purchased_credits integer not null default 0,
  promo_credits integer not null default 0,
  taken_at timestamptz not null default now()
);
alter table public.credit_snapshot enable row level security;
drop policy if exists "surat: egasi" on public.credit_snapshot;
create policy "surat: egasi" on public.credit_snapshot for select to authenticated using (user_id = auth.uid());
insert into public.credit_snapshot(user_id, credits, plan, plan_expires_at, purchased_credits, promo_credits)
select p.id, p.credits, p.plan, p.plan_expires_at,
  coalesce((select sum(credits) from public.payment_requests r where r.user_id = p.id and r.status = 'approved'), 0),
  coalesce((select sum(c.credits) from public.promo_redemptions x join public.promo_codes c on c.id = x.code_id where x.user_id = p.id), 0)
from public.profiles p on conflict (user_id) do nothing;

-- Limit jurnali
create table if not exists public.usage_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  feature text not null,
  units numeric not null check (units >= 0),
  status text not null default 'reserved' check (status in ('reserved','completed','released')),
  plan text, plan_version integer,
  job_id text, idem_key text,
  created_at timestamptz not null default now(),
  settled_at timestamptz
);
create unique index if not exists usage_idem_idx on public.usage_events(user_id, idem_key) where idem_key is not null;
create index if not exists usage_user_idx on public.usage_events(user_id, feature, created_at desc);
alter table public.usage_events enable row level security;
drop policy if exists "limit: egasi ko'radi" on public.usage_events;
create policy "limit: egasi ko'radi" on public.usage_events for select to authenticated using (user_id = auth.uid());

-- Promo/admin bergan qo'shimcha limit
create table if not exists public.usage_bonus (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  feature text not null,
  units numeric not null,
  source text,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.usage_bonus enable row level security;
drop policy if exists "bonus: egasi" on public.usage_bonus;
create policy "bonus: egasi" on public.usage_bonus for select to authenticated using (user_id = auth.uid());

alter table public.promo_codes add column if not exists bonus_feature text;
alter table public.promo_codes add column if not exists bonus_units numeric;
alter table public.promo_codes add column if not exists bonus_days integer;

-- Tarif × amal × oyna jadvali (versiyalangan). Sonlar — taklif; admin paneldan tasdiqlanadi.
insert into public.app_settings(key, value) values ('plan_limits', '{
  "version": 1,
  "features": {
    "chat":     {"label":"AFEKS 2.5 xabarlari",        "unit":"xabar"},
    "chat_pro": {"label":"AFEKS 3.1/3.5 Pro xabarlari", "unit":"xabar"},
    "web":      {"label":"Internetdan izlanish",       "unit":"izlanish"},
    "image":    {"label":"Rasm yaratish",               "unit":"rasm"},
    "slides":   {"label":"Prezentatsiya",               "unit":"prezentatsiya"},
    "motion":   {"label":"Motion video",                "unit":"soniya"},
    "video":    {"label":"AI generativ video",          "unit":"soniya"},
    "research": {"label":"Assignment",                  "unit":"ish"}
  },
  "plans": {
    "free":  {"chat":{"h6":40,"d7":200},   "chat_pro":{"h6":0,"d7":0},     "web":{"h6":10,"d7":40},   "image":{"h6":8,"d7":30},    "slides":{"h6":2,"d7":6},   "motion":{"h6":60,"d7":180},   "video":{"h6":10,"d7":20},   "research":{"h6":1,"d7":3}},
    "pro":   {"chat":{"h6":300,"d7":1500}, "chat_pro":{"h6":100,"d7":500}, "web":{"h6":60,"d7":300},  "image":{"h6":60,"d7":300},  "slides":{"h6":10,"d7":50}, "motion":{"h6":300,"d7":1500}, "video":{"h6":60,"d7":300},  "research":{"h6":5,"d7":25}},
    "ultra": {"chat":{"h6":1000,"d7":5000},"chat_pro":{"h6":400,"d7":2000},"web":{"h6":200,"d7":1000},"image":{"h6":200,"d7":1000},"slides":{"h6":30,"d7":150},"motion":{"h6":900,"d7":4500}, "video":{"h6":180,"d7":900}, "research":{"h6":15,"d7":75}}
  },
  "voice": {"free_session_minutes": 15, "paid_session_minutes": null}
}'::jsonb) on conflict (key) do nothing;

-- Joriy tarif (muddati o'tgan bo'lsa free)
create or replace function public.afeks_plan_of(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when plan <> 'free' and plan_expires_at is not null and plan_expires_at < now() then 'free'
              when plan = 'business' then 'ultra' else plan end from public.profiles where id = p_user;
$$;

-- Bir amal uchun holat: limit, sarf (yakunlangan + 2 soatdan yosh rezerv), bonus, keyingi bo'shash vaqti
create or replace function public.afeks_usage_state(p_user uuid, p_feature text) returns json
language plpgsql stable security definer set search_path = public as $$
declare cfg jsonb; pl text; lim jsonb; b6 numeric; b7 numeric; u6 numeric; u7 numeric; r numeric; n6 timestamptz; n7 timestamptz; adm boolean;
begin
  select value into cfg from public.app_settings where key = 'plan_limits';
  pl := public.afeks_plan_of(p_user);
  select role = 'admin' into adm from public.profiles where id = p_user;
  lim := cfg -> 'plans' -> pl -> p_feature;
  select coalesce(sum(units),0) into b6 from public.usage_bonus where user_id = p_user and feature = p_feature and (expires_at is null or expires_at > now());
  b7 := b6;
  select coalesce(sum(units) filter (where created_at > now() - interval '6 hours'),0), coalesce(sum(units),0),
         coalesce(sum(units) filter (where status = 'reserved'),0)
    into u6, u7, r
    from public.usage_events
   where user_id = p_user and feature = p_feature and created_at > now() - interval '7 days'
     and (status = 'completed' or (status = 'reserved' and created_at > now() - interval '2 hours'));
  -- eng eski hisobdagi yozuv qachon oynadan chiqadi
  select min(created_at) + interval '6 hours' into n6 from public.usage_events where user_id = p_user and feature = p_feature and created_at > now() - interval '6 hours' and status <> 'released';
  select min(created_at) + interval '7 days' into n7 from public.usage_events where user_id = p_user and feature = p_feature and created_at > now() - interval '7 days' and status <> 'released';
  return json_build_object('feature', p_feature, 'plan', pl, 'admin', coalesce(adm,false), 'version', cfg->'version',
    'unit', cfg->'features'->p_feature->>'unit', 'label', cfg->'features'->p_feature->>'label',
    'h6', coalesce((lim->>'h6')::numeric, 0) + b6, 'd7', coalesce((lim->>'d7')::numeric, 0) + b7,
    'used_h6', u6, 'used_d7', u7, 'reserved', r, 'next_h6', n6, 'next_d7', n7);
end $$;
revoke all on function public.afeks_usage_state(uuid, text) from public, anon;

-- Foydalanuvchi o'z holatini ko'radi
create or replace function public.afeks_my_usage() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('plan', public.afeks_plan_of(auth.uid()),
    'config', (select value from public.app_settings where key = 'plan_limits'),
    'features', (select json_agg(public.afeks_usage_state(auth.uid(), f)) from jsonb_object_keys((select value->'features' from public.app_settings where key = 'plan_limits')) f));
$$;
grant execute on function public.afeks_my_usage() to authenticated;

-- Rezerv: ikkala oynada joy bo'lsa yozadi. Parallel so'rovlar foydalanuvchi qulfi bilan navbatlanadi.
create or replace function public.afeks_reserve(p_user uuid, p_feature text, p_units numeric, p_idem text default null, p_job text default null) returns json
language plpgsql security definer set search_path = public as $$
declare st json; ex public.usage_events; pr public.profiles; new_id uuid; n_min int;
begin
  perform pg_advisory_xact_lock(hashtext(p_user::text));
  select * into pr from public.profiles where id = p_user;
  if not found then return json_build_object('ok',false,'code','auth','error','Profil topilmadi'); end if;
  if pr.banned then return json_build_object('ok',false,'code','banned','error','Akkaunt bloklangan'); end if;
  if p_idem is not null then
    select * into ex from public.usage_events where user_id = p_user and idem_key = p_idem;
    if found then return json_build_object('ok', ex.status <> 'released', 'id', ex.id, 'duplicate', true, 'status', ex.status); end if;
  end if;
  -- suiiste'moldan texnik himoya (tarif limiti emas): daqiqasiga 30 ta ish
  select count(*) into n_min from public.usage_events where user_id = p_user and created_at > now() - interval '1 minute';
  if n_min >= 30 then return json_build_object('ok',false,'code','rate_minute','error','Juda tez yuborilmoqda. Bir daqiqadan keyin qayta urinib ko‘ring.'); end if;
  st := public.afeks_usage_state(p_user, p_feature);
  if not (st->>'admin')::boolean then
    if (st->>'h6')::numeric <= 0 and (st->>'d7')::numeric <= 0 then
      return json_build_object('ok',false,'code','plan','error','Bu imkoniyat joriy tarifingizda mavjud emas.','state',st);
    end if;
    if (st->>'used_h6')::numeric + p_units > (st->>'h6')::numeric then
      return json_build_object('ok',false,'code','limit_h6','error','6 soatlik limit','state',st,'need',p_units);
    end if;
    if (st->>'used_d7')::numeric + p_units > (st->>'d7')::numeric then
      return json_build_object('ok',false,'code','limit_d7','error','7 kunlik limit','state',st,'need',p_units);
    end if;
  end if;
  insert into public.usage_events(user_id, feature, units, plan, plan_version, idem_key, job_id)
    values (p_user, p_feature, p_units, st->>'plan', (st->>'version')::int, p_idem, p_job) returning usage_events.id into new_id;
  update public.profiles set last_seen_at = now() where profiles.id = p_user;
  return json_build_object('ok',true,'id',new_id,'state',st);
end $$;
revoke all on function public.afeks_reserve(uuid, text, numeric, text, text) from public, anon, authenticated;

-- Yakunlash: faqat yetkazilgan qism sarf bo'ladi (p_units null — rezerv to'liq)
create or replace function public.afeks_settle(p_id uuid, p_units numeric default null) returns void
language sql security definer set search_path = public as $$
  update public.usage_events set status = case when coalesce(p_units, units) <= 0 then 'released' else 'completed' end,
    units = greatest(0, least(units, coalesce(p_units, units))), settled_at = now()
  where id = p_id and status = 'reserved';
$$;
revoke all on function public.afeks_settle(uuid, numeric) from public, anon, authenticated;

create or replace function public.afeks_release(p_id uuid) returns void
language sql security definer set search_path = public as $$
  update public.usage_events set status = 'released', settled_at = now() where id = p_id and status = 'reserved';
$$;
revoke all on function public.afeks_release(uuid) from public, anon, authenticated;

-- Promo kod: aniq holatlar (TZ-05)
create or replace function public.afeks_redeem_promo(p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare c public.promo_codes; uid uuid := auth.uid(); new_exp timestamptz; code text := upper(trim(coalesce(p_code,'')));
begin
  if uid is null then return json_build_object('ok',false,'code','auth','error','Avval tizimga kiring'); end if;
  if code = '' then return json_build_object('ok',false,'code','empty','error','Promo kodni kiriting'); end if;
  perform pg_advisory_xact_lock(hashtext(uid::text || 'promo'));
  select * into c from public.promo_codes where upper(promo_codes.code) = code for update;
  if not found or not c.active then return json_build_object('ok',false,'code','not_found','error','Bunday promo kod mavjud emas'); end if;
  if c.starts_at > now() then return json_build_object('ok',false,'code','not_started','error','Promo kod hali faol emas'); end if;
  if c.expires_at is not null and c.expires_at < now() then return json_build_object('ok',false,'code','expired','error','Promo kod muddati tugagan'); end if;
  if exists (select 1 from public.promo_redemptions where code_id = c.id and user_id = uid) then
    return json_build_object('ok',false,'code','used','error','Siz bu koddan allaqachon foydalangansiz'); end if;
  if c.max_uses is not null and c.used_count >= c.max_uses then return json_build_object('ok',false,'code','exhausted','error','Promo kod ishlatilish soni tugagan'); end if;
  if c.plan is not null and public.afeks_plan_of(uid) in ('ultra') and c.plan = 'pro' then
    return json_build_object('ok',false,'code','plan_mismatch','error','Bu kod joriy tarifingizga mos emas (sizda allaqachon Ultra)'); end if;
  insert into public.promo_redemptions(code_id, user_id) values (c.id, uid);
  update public.promo_codes set used_count = used_count + 1 where id = c.id;
  if c.plan is not null and coalesce(c.plan_days,0) > 0 then
    select greatest(coalesce(plan_expires_at, now()), now()) + make_interval(days => c.plan_days) into new_exp from public.profiles where id = uid;
    update public.profiles set plan = c.plan, plan_expires_at = new_exp where id = uid;
  end if;
  if c.bonus_feature is not null and coalesce(c.bonus_units,0) > 0 then
    insert into public.usage_bonus(user_id, feature, units, source, expires_at)
      values (uid, c.bonus_feature, c.bonus_units, 'promo:' || c.code, now() + make_interval(days => coalesce(c.bonus_days, 7)));
  end if;
  return json_build_object('ok',true,'code','activated','plan',c.plan,'plan_days',c.plan_days,'plan_expires_at',new_exp,
    'bonus_feature',c.bonus_feature,'bonus_units',c.bonus_units,'bonus_days',coalesce(c.bonus_days,7));
end $$;
grant execute on function public.afeks_redeem_promo(text) to authenticated;

-- Promo tafsilotini faollashtirishdan oldin ko'rsatish (kodni oshkor qilmasdan)
create or replace function public.afeks_promo_preview(p_code text) returns json
language sql stable security definer set search_path = public as $$
  select case when c.id is null or not c.active then json_build_object('ok',false,'code','not_found')
    else json_build_object('ok',true,'plan',c.plan,'plan_days',c.plan_days,'bonus_feature',c.bonus_feature,'bonus_units',c.bonus_units,'bonus_days',coalesce(c.bonus_days,7),'expires_at',c.expires_at) end
  from (select 1) x left join public.promo_codes c on upper(c.code) = upper(trim(coalesce(p_code,'')));
$$;
grant execute on function public.afeks_promo_preview(text) to authenticated;

-- Uzoq ishlar (TZ-32): holat serverda, ish ID bo'yicha
create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null,
  status text not null default 'queued' check (status in ('queued','planning','generating','exporting','done','error','cancelled')),
  stage text, total_units numeric not null default 0, done_units numeric not null default 0,
  reservation_id uuid, data jsonb not null default '{}'::jsonb, error text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists jobs_user_idx on public.jobs(user_id, created_at desc);
alter table public.jobs enable row level security;
drop policy if exists "ish: egasi ko'radi" on public.jobs;
create policy "ish: egasi ko'radi" on public.jobs for select to authenticated using (user_id = auth.uid());
alter table public.assignments add column if not exists regen_count integer not null default 0;
alter table public.assignments add column if not exists job_id uuid;
