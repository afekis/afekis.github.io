-- Study: saqlangan darslar + "study" limiti (6 soat / 7 kun)
create table if not exists public.study_lessons (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  topic text not null,
  level text,
  data jsonb not null default '{}'::jsonb,
  progress jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists study_lessons_user_idx on public.study_lessons(user_id, created_at desc);
alter table public.study_lessons enable row level security;
drop policy if exists study_own_select on public.study_lessons;
create policy study_own_select on public.study_lessons for select using (auth.uid() = user_id);
drop policy if exists study_own_update on public.study_lessons;
create policy study_own_update on public.study_lessons for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists study_own_delete on public.study_lessons;
create policy study_own_delete on public.study_lessons for delete using (auth.uid() = user_id);

update public.app_settings set value = jsonb_set(jsonb_set(jsonb_set(jsonb_set(value,
  '{features,study}', '{"label":"Study darslari","unit":"dars"}'::jsonb),
  '{plans,free,study}', '{"h6":3,"d7":10}'::jsonb),
  '{plans,pro,study}', '{"h6":15,"d7":60}'::jsonb),
  '{plans,ultra,study}', '{"h6":40,"d7":200}'::jsonb)
where key = 'plan_limits' and not (value->'features' ? 'study');
