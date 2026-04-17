create table if not exists public.security_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  event_type text not null,
  timestamp timestamptz not null default now(),
  status text not null
);

alter table public.security_logs enable row level security;

create policy "security_logs_select_own"
on public.security_logs
for select
to authenticated
using (auth.uid() = user_id);

create policy "security_logs_insert_own"
on public.security_logs
for insert
to authenticated
with check (auth.uid() = user_id);

