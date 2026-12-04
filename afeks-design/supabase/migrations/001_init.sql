-- AFEKS Design — asosiy sxema
-- Supabase SQL Editor'da yoki migratsiya sifatida ishga tushiring.

create extension if not exists pgcrypto;

-- ===================== PROFILLAR =====================
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  avatar_url text,
  telegram_id bigint unique,
  role text not null default 'user' check (role in ('user','admin')),
  plan text not null default 'free' check (plan in ('free','pro','business')),
  plan_expires_at timestamptz,
  credits integer not null default 30 check (credits >= 0),
  settings jsonb not null default '{}'::jsonb,
  banned boolean not null default false,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz
);

-- Admin bo'ladigan emaillar (o'zingiznikini qo'shing)
create table if not exists public.admin_emails (email text primary key);
insert into public.admin_emails(email) values ('amirhonjumanyozv@gmail.com') on conflict do nothing;

create or replace function public.afeks_handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url, telegram_id, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(new.email,'@',1)),
    new.raw_user_meta_data->>'avatar_url',
    nullif(new.raw_user_meta_data->>'telegram_id','')::bigint,
    case when exists (select 1 from public.admin_emails a where lower(a.email) = lower(new.email)) then 'admin' else 'user' end
  ) on conflict (id) do nothing;
  return new;
end $$;

create trigger afeks_on_auth_user_created after insert on auth.users
for each row execute function public.afeks_handle_new_user();

create or replace function public.afeks_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- Foydalanuvchi o'z rolini, kreditini, tarifini o'zgartira olmasin
create or replace function public.afeks_protect_profile_fields() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.afeks_is_admin() then
    new.role := old.role; new.plan := old.plan; new.plan_expires_at := old.plan_expires_at;
    new.credits := old.credits; new.banned := old.banned; new.telegram_id := old.telegram_id; new.email := old.email;
  end if;
  return new;
end $$;
create trigger afeks_protect_profile before update on public.profiles
for each row execute function public.afeks_protect_profile_fields();

-- ===================== CHAT =====================
create table if not exists public.chats (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null default 'Yangi chat',
  mode text not null default 'chat',
  model text not null default 'afeks-2.5',
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists chats_user_idx on public.chats(user_id, updated_at desc);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.chats(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('user','assistant','system')),
  content text not null default '',
  attachments jsonb not null default '[]'::jsonb,
  model text,
  created_at timestamptz not null default now()
);
create index if not exists messages_chat_idx on public.messages(chat_id, created_at);

-- ===================== GENERATSIYALAR (log + rate limit) =====================
create table if not exists public.generations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  kind text not null,             -- chat | image | video | research | voice | slides
  model text,
  provider text,
  status text not null default 'ok',  -- ok | error
  prompt text,
  result_url text,
  error text,
  credits integer not null default 0,
  duration_ms integer,
  created_at timestamptz not null default now()
);
create index if not exists generations_user_idx on public.generations(user_id, created_at desc);
create index if not exists generations_created_idx on public.generations(created_at desc);

-- ===================== ASSIGNMENTLAR =====================
create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  topic text not null,
  kind text not null default 'referat',
  level text,
  language text not null default 'uz',
  pages integer not null default 5,
  status text not null default 'pending',
  content text,
  sources jsonb not null default '[]'::jsonb,
  model text,
  created_at timestamptz not null default now()
);

-- ===================== PROMO-KODLAR =====================
create table if not exists public.promo_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  credits integer not null default 0,
  plan text check (plan in ('pro','business')),
  plan_days integer not null default 0,
  max_uses integer,               -- null = cheksiz
  used_count integer not null default 0,
  starts_at timestamptz not null default now(),
  expires_at timestamptz,         -- null = muddatsiz
  active boolean not null default true,
  note text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create table if not exists public.promo_redemptions (
  id uuid primary key default gen_random_uuid(),
  code_id uuid not null references public.promo_codes(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (code_id, user_id)
);

create or replace function public.afeks_redeem_promo(p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare c public.promo_codes; uid uuid := auth.uid(); new_exp timestamptz;
begin
  if uid is null then return json_build_object('ok',false,'error','Avval tizimga kiring'); end if;
  select * into c from public.promo_codes where upper(code) = upper(trim(p_code)) for update;
  if not found or not c.active then return json_build_object('ok',false,'error','Promo-kod topilmadi'); end if;
  if c.starts_at > now() then return json_build_object('ok',false,'error','Promo-kod hali boshlanmagan'); end if;
  if c.expires_at is not null and c.expires_at < now() then return json_build_object('ok',false,'error','Promo-kod muddati tugagan'); end if;
  if c.max_uses is not null and c.used_count >= c.max_uses then return json_build_object('ok',false,'error','Promo-kod limiti tugagan'); end if;
  if exists (select 1 from public.promo_redemptions where code_id = c.id and user_id = uid) then
    return json_build_object('ok',false,'error','Siz bu koddan allaqachon foydalangansiz'); end if;

  insert into public.promo_redemptions(code_id, user_id) values (c.id, uid);
  update public.promo_codes set used_count = used_count + 1 where id = c.id;
  if c.plan is not null and c.plan_days > 0 then
    select greatest(coalesce(plan_expires_at, now()), now()) + make_interval(days => c.plan_days) into new_exp from public.profiles where id = uid;
    update public.profiles set plan = c.plan, plan_expires_at = new_exp, credits = credits + c.credits where id = uid;
  else
    update public.profiles set credits = credits + c.credits where id = uid;
  end if;
  return json_build_object('ok',true,'credits',c.credits,'plan',c.plan,'plan_days',c.plan_days);
end $$;

-- ===================== SOZLAMALAR =====================
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

insert into public.app_settings(key, value) values
('limits', '{
  "free":     {"per_minute": 6,  "per_day": 60,   "credits_month": 30},
  "pro":      {"per_minute": 20, "per_day": 600,  "credits_month": 600},
  "business": {"per_minute": 60, "per_day": 3000, "credits_month": 3000}
}'),
('costs', '{"chat_2_5":0, "chat_3_5_pro":1, "image":2, "video":10, "research":5, "voice":0, "slides":3}'),
('models', '{
  "afeks-2.5": [
    {"provider":"groq","model":"openai/gpt-oss-120b"},
    {"provider":"gemini","model":"gemini-3.5-flash"},
    {"provider":"sambanova","model":"DeepSeek-V3.1"},
    {"provider":"mistral","model":"mistral-small-latest"},
    {"provider":"openrouter","model":"openrouter/auto"}
  ],
  "afeks-3.5-pro": [
    {"provider":"gemini","model":"gemini-3.1-pro-preview"},
    {"provider":"openrouter","model":"openrouter/auto"},
    {"provider":"sambanova","model":"DeepSeek-V3.1"},
    {"provider":"mistral","model":"mistral-large-latest"},
    {"provider":"groq","model":"openai/gpt-oss-120b"}
  ],
  "image": [
    {"provider":"cloudflare","model":"flux-1-schnell"},
    {"provider":"pollinations","model":"flux"},
    {"provider":"huggingface","model":"black-forest-labs/FLUX.1-schnell"},
    {"provider":"openrouter","model":"google/gemini-3.1-flash-image-preview"}
  ],
  "video": [
    {"provider":"colab","model":"colab-server"},
    {"provider":"pollinations","model":"seedance"},
    {"provider":"pollinations","model":"veo"}
  ],
  "research": [
    {"provider":"gemini","model":"gemini-3.5-flash"},
    {"provider":"openrouter","model":"openrouter/auto"}
  ],
  "stt": [{"provider":"groq","model":"whisper-large-v3"}]
}'),
('colab_url', '"https://silver-cooks-hope.loca.lt"'),
('cloudflare_worker_url', '""'),
('announcement', '""')
on conflict (key) do nothing;

-- ===================== MUAMMOLAR (admin uchun) =====================
create table if not exists public.issues (
  id uuid primary key default gen_random_uuid(),
  level text not null default 'error' check (level in ('error','warn','user')),
  source text,
  title text not null,
  details text,
  user_id uuid references public.profiles(id) on delete set null,
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);

-- ===================== RATE LIMIT + KREDIT =====================
-- Har bir foydalanuvchi so'rovi (ichki qadamlar emas) shu jadvalga yoziladi.
create table if not exists public.requests (
  id bigserial primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null,
  created_at timestamptz not null default now()
);
create index if not exists requests_user_idx on public.requests(user_id, created_at desc);
alter table public.requests enable row level security;
create policy "so'rovlar: egasi yoki admin o'qiydi" on public.requests for select using (user_id = auth.uid() or public.afeks_is_admin());
-- Faqat edge function (service_role) chaqiradi.
create or replace function public.afeks_spend(p_user uuid, p_kind text, p_cost integer) returns json
language plpgsql security definer set search_path = public as $$
declare pr public.profiles; lim jsonb; per_min int; per_day int; n_min int; n_day int;
begin
  select * into pr from public.profiles where id = p_user for update;
  if not found then return json_build_object('ok',false,'error','Profil topilmadi'); end if;
  if pr.banned then return json_build_object('ok',false,'error','Akkaunt bloklangan'); end if;
  if pr.plan <> 'free' and pr.plan_expires_at is not null and pr.plan_expires_at < now() then
    update public.profiles set plan = 'free', plan_expires_at = null where id = p_user;
    pr.plan := 'free';
  end if;
  select value -> pr.plan into lim from public.app_settings where key = 'limits';
  per_min := coalesce((lim->>'per_minute')::int, 6);
  per_day := coalesce((lim->>'per_day')::int, 60);
  select count(*) filter (where created_at > now() - interval '1 minute'),
         count(*) filter (where created_at > now() - interval '1 day')
    into n_min, n_day from public.requests where user_id = p_user and created_at > now() - interval '1 day';
  if n_min >= per_min then return json_build_object('ok',false,'error','Juda tez! Bir daqiqada '||per_min||' ta so''rov mumkin. Biroz kuting.','code','rate_minute'); end if;
  if n_day >= per_day then return json_build_object('ok',false,'error','Kunlik limit ('||per_day||') tugadi. Ertaga yoki Pro tarifda davom eting.','code','rate_day'); end if;
  if p_cost > 0 and pr.credits < p_cost then return json_build_object('ok',false,'error','Kredit yetarli emas: kerak '||p_cost||', bor '||pr.credits||'. Promo-kod yoki Pro tarif.','code','credits'); end if;
  if p_cost > 0 then update public.profiles set credits = credits - p_cost where id = p_user; end if;
  insert into public.requests(user_id, kind) values (p_user, p_kind);
  update public.profiles set last_seen_at = now() where id = p_user;
  return json_build_object('ok',true,'plan',pr.plan,'credits',pr.credits - greatest(p_cost,0));
end $$;

create or replace function public.afeks_refund(p_user uuid, p_cost integer) returns void
language sql security definer set search_path = public as $$
  update public.profiles set credits = credits + greatest(p_cost,0) where id = p_user;
$$;

revoke all on function public.afeks_spend(uuid,text,integer) from public, anon, authenticated;
revoke all on function public.afeks_refund(uuid,integer) from public, anon, authenticated;
grant execute on function public.afeks_redeem_promo(text) to authenticated;

-- Admin statistikasi
create or replace function public.afeks_admin_stats() returns json
language plpgsql security definer set search_path = public as $$
begin
  if not public.afeks_is_admin() then raise exception 'not admin'; end if;
  return json_build_object(
    'users', (select count(*) from public.profiles),
    'users_today', (select count(*) from public.profiles where created_at > now() - interval '1 day'),
    'paid', (select count(*) from public.profiles where plan <> 'free'),
    'gens_today', (select count(*) from public.generations where created_at > now() - interval '1 day'),
    'errors_today', (select count(*) from public.generations where status = 'error' and created_at > now() - interval '1 day'),
    'open_issues', (select count(*) from public.issues where not resolved),
    'by_kind', (select coalesce(json_object_agg(kind, n), '{}'::json) from (select kind, count(*) n from public.generations where created_at > now() - interval '1 day' group by kind) t),
    'by_provider', (select coalesce(json_agg(t), '[]'::json) from (select provider, count(*) filter (where status='ok') ok, count(*) filter (where status='error') err from public.generations where created_at > now() - interval '1 day' and provider is not null group by provider) t)
  );
end $$;
grant execute on function public.afeks_admin_stats() to authenticated;

-- ===================== RLS =====================
alter table public.profiles enable row level security;
alter table public.chats enable row level security;
alter table public.messages enable row level security;
alter table public.generations enable row level security;
alter table public.assignments enable row level security;
alter table public.promo_codes enable row level security;
alter table public.promo_redemptions enable row level security;
alter table public.app_settings enable row level security;
alter table public.issues enable row level security;
alter table public.admin_emails enable row level security;

create policy "profil: o'zi yoki admin o'qiydi" on public.profiles for select using (id = auth.uid() or public.afeks_is_admin());
create policy "profil: o'zi yoki admin yangilaydi" on public.profiles for update using (id = auth.uid() or public.afeks_is_admin());

create policy "chat: egasi" on public.chats for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "xabar: egasi" on public.messages for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "generatsiya: egasi yoki admin o'qiydi" on public.generations for select using (user_id = auth.uid() or public.afeks_is_admin());

create policy "assignment: egasi" on public.assignments for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "assignment: admin o'qiydi" on public.assignments for select using (public.afeks_is_admin());

create policy "promo: admin" on public.promo_codes for all using (public.afeks_is_admin()) with check (public.afeks_is_admin());
create policy "promo ishlatish: o'zi yoki admin" on public.promo_redemptions for select using (user_id = auth.uid() or public.afeks_is_admin());

create policy "sozlamalar: hamma o'qiydi" on public.app_settings for select using (true);
create policy "sozlamalar: admin yozadi" on public.app_settings for all using (public.afeks_is_admin()) with check (public.afeks_is_admin());

create policy "muammo: admin" on public.issues for all using (public.afeks_is_admin()) with check (public.afeks_is_admin());
create policy "muammo: foydalanuvchi shikoyat yozadi" on public.issues for insert with check (level = 'user' and user_id = auth.uid());

create policy "admin emaillar: admin" on public.admin_emails for all using (public.afeks_is_admin()) with check (public.afeks_is_admin());

-- ===================== STORAGE =====================
insert into storage.buckets (id, name, public) values ('media', 'media', true) on conflict (id) do nothing;
create policy "media: egasi yuklaydi" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);

-- ===================== PREZENTATSIYALAR =====================
create table if not exists public.decks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null default 'Prezentatsiya',
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.decks enable row level security;
create policy "deck: egasi" on public.decks for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Mavjud foydalanuvchilar uchun profil
insert into public.profiles (id, email, full_name)
select u.id, u.email, coalesce(u.raw_user_meta_data->>'full_name', split_part(u.email,'@',1)) from auth.users u
on conflict (id) do nothing;
update public.profiles set role = 'admin' where lower(email) in (select lower(email) from public.admin_emails);

-- ===================== VAULT (API kalitlar) =====================
-- Kalitlarni SQL Editor'da qo'shing (kodga YOZMANG):
--   select vault.create_secret('<qiymat>', 'GROQ_API_KEY', 'AFEKS Design API kaliti');
create or replace function public.afeks_get_secrets() returns json
language sql security definer set search_path = public, vault as $$
  select coalesce(json_object_agg(name, decrypted_secret), '{}'::json) from vault.decrypted_secrets
  where name in ('OPENROUTER_API_KEY','HF_TOKEN','GROQ_API_KEY','GEMINI_API_KEY','MISTRAL_API_KEY','SAMBANOVA_API_KEY','POLLINATIONS_API_KEY','TELEGRAM_BOT_TOKEN','CF_WORKER_KEY');
$$;
revoke all on function public.afeks_get_secrets() from public, anon, authenticated;
grant execute on function public.afeks_get_secrets() to service_role;
