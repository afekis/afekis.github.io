-- Test javoblari o'quvchiga ko'rinmasin: alohida jadval, RLS yoqilgan, siyosat yo'q (faqat service role o'qiydi)
create table if not exists public.study_secrets (
  lesson_id uuid primary key references public.study_lessons(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.study_secrets enable row level security;
revoke all on public.study_secrets from anon, authenticated;
