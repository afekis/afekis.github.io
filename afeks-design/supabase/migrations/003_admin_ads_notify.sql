-- AFEKS Design v3: alohida admin (parol + Telegram OTP), shaxsiy xabar/takliflar, reklama, kalitlarni boshqarish.
-- Kalitlar va parol faqat bazada (xeshlangan / Vault). Bu faylda maxfiy qiymat yo'q.

-- login kodlari: admin turi
alter table public.login_codes drop constraint if exists login_codes_kind_check;
alter table public.login_codes add constraint login_codes_kind_check check (kind in ('email','phone','admin'));

-- admin sessiyalari (faqat server, service_role)
create table if not exists public.admin_sessions (
  token_hash text primary key,
  ip text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_seen timestamptz not null default now()
);
alter table public.admin_sessions enable row level security;

-- ---------------------------------------------------------------- xabarlar / takliflar
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,   -- null = hammaga
  audience_plan text,                                               -- null = barcha tariflar
  kind text not null default 'message' check (kind in ('message','offer','update')),
  title text not null,
  body text not null default '',
  cta_label text,
  cta_url text,
  promo_code text,
  channels text[] not null default '{app}',
  send_at timestamptz not null default now(),
  expires_at timestamptz,
  tg_sent_at timestamptz,
  tg_sent_count integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications(user_id, send_at desc);
alter table public.notifications enable row level security;
drop policy if exists "xabar: o'qish" on public.notifications;
create policy "xabar: o'qish" on public.notifications for select to authenticated using (
  'app' = any(channels) and send_at <= now() and (expires_at is null or expires_at > now())
  and (user_id = auth.uid() or (user_id is null and (audience_plan is null or audience_plan = (select plan from public.profiles where id = auth.uid()))))
);

create table if not exists public.notification_reads (
  notification_id uuid not null references public.notifications(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  read_at timestamptz not null default now(),
  clicked boolean not null default false,
  primary key (notification_id, user_id)
);
alter table public.notification_reads enable row level security;
drop policy if exists "o'qildi: egasi" on public.notification_reads;
create policy "o'qildi: egasi" on public.notification_reads for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------------------------------------------------------------- reklama (Free tarif)
create table if not exists public.ads (
  id uuid primary key default gen_random_uuid(),
  advertiser text not null default '',
  title text not null,
  body text not null default '',
  image_url text,
  cta_label text not null default 'Batafsil',
  url text not null,
  plans text[] not null default '{free}',
  active boolean not null default true,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  display_seconds integer not null default 150,
  views integer not null default 0,
  clicks integer not null default 0,
  created_at timestamptz not null default now()
);
alter table public.ads enable row level security;
drop policy if exists "reklama: ko'rish" on public.ads;
create policy "reklama: ko'rish" on public.ads for select to authenticated using (
  active and starts_at <= now() and (ends_at is null or ends_at > now())
  and (select plan from public.profiles where id = auth.uid()) = any(plans)
);

create table if not exists public.ad_views (
  ad_id uuid not null references public.ads(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  seen_at timestamptz not null default now(),
  clicked boolean not null default false,
  primary key (ad_id, user_id)
);
alter table public.ad_views enable row level security;
drop policy if exists "reklama ko'rildi: egasi" on public.ad_views;
create policy "reklama ko'rildi: egasi" on public.ad_views for select to authenticated using (user_id = auth.uid());

create or replace function public.afeks_ad_seen(p_ad uuid, p_click boolean default false) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  if p_click then
    update public.ad_views set clicked = true where ad_id = p_ad and user_id = auth.uid() and not clicked;
    if found then update public.ads set clicks = clicks + 1 where id = p_ad; end if;
  else
    insert into public.ad_views(ad_id, user_id) values (p_ad, auth.uid()) on conflict do nothing;
    if found then update public.ads set views = views + 1 where id = p_ad; end if;
  end if;
end $$;
grant execute on function public.afeks_ad_seen(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------- server-only yordamchilar
create or replace function public.afeks_decide_payment_srv(p_id uuid, p_approve boolean, p_note text default null) returns json
language plpgsql security definer set search_path = public as $$
declare r public.payment_requests; new_exp timestamptz;
begin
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
  return json_build_object('ok', true, 'user_id', r.user_id, 'credits', r.credits, 'title', r.title);
end $$;
revoke all on function public.afeks_decide_payment_srv(uuid, boolean, text) from public, anon, authenticated;

-- API kalitni Vault'ga yozish / almashtirish (faqat server)
create or replace function public.afeks_set_secret(p_name text, p_value text) returns void
language plpgsql security definer set search_path = public, vault as $$
declare sid uuid;
begin
  if p_name !~ '^[A-Z][A-Z0-9_]{2,60}$' then raise exception 'kalit nomi noto''g''ri'; end if;
  select id into sid from vault.secrets where name = p_name;
  if sid is null then perform vault.create_secret(p_value, p_name, 'AFEKS Design API kaliti');
  else perform vault.update_secret(sid, p_value, p_name, 'AFEKS Design API kaliti'); end if;
end $$;
revoke all on function public.afeks_set_secret(text, text) from public, anon, authenticated;

create or replace function public.afeks_secret_names() returns table(name text, updated_at timestamptz, tail text)
language sql security definer set search_path = public, vault as $$
  select s.name, s.updated_at, right(d.decrypted_secret, 4) from vault.secrets s join vault.decrypted_secrets d on d.id = s.id
  where s.description = 'AFEKS Design API kaliti' order by s.name;
$$;
revoke all on function public.afeks_secret_names() from public, anon, authenticated;

-- Admin statistikasi (server uchun)
create or replace function public.afeks_admin_stats_srv() returns json
language sql security definer set search_path = public as $$
  select json_build_object(
    'users', (select count(*) from public.profiles),
    'users_today', (select count(*) from public.profiles where created_at > now() - interval '1 day'),
    'users_week', (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    'paid', (select count(*) from public.profiles where plan in ('pro','ultra','business')),
    'gens_today', (select count(*) from public.generations where created_at > now() - interval '1 day'),
    'errors_today', (select count(*) from public.generations where status = 'error' and created_at > now() - interval '1 day'),
    'open_issues', (select count(*) from public.issues where not resolved),
    'pending_payments', (select count(*) from public.payment_requests where status = 'pending'),
    'revenue_month', (select coalesce(sum(amount_uzs),0) from public.payment_requests where status = 'approved' and decided_at > date_trunc('month', now())),
    'messages_today', (select count(*) from public.messages where created_at > now() - interval '1 day'),
    'by_kind', (select coalesce(json_object_agg(kind, n), '{}'::json) from (select kind, count(*) n from public.generations where created_at > now() - interval '7 days' group by kind) t),
    'by_day', (select coalesce(json_agg(json_build_object('d', d, 'n', n) order by d), '[]'::json) from (select date_trunc('day', created_at)::date d, count(*) n from public.profiles where created_at > now() - interval '14 days' group by 1) t)
  );
$$;
revoke all on function public.afeks_admin_stats_srv() from public, anon, authenticated;

-- Eski "admin rol" orqali ochiladigan RLS siyosatlari qoladi, lekin ilova ichidagi admin sahifasi o'chirildi.
