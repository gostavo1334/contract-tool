-- Security audit logs for login, failed login, rate-limit block, and logout events.

create table if not exists public.security_logs (
  id            bigint generated always as identity primary key,
  event_type    text not null check (event_type in ('login_success', 'login_failed', 'login_blocked', 'logout')),
  username      text not null default '',
  display_name  text not null default '',
  role          text not null default '',
  branch_code   text not null default '',
  ip_address    text not null default '',
  country       text not null default '',
  region        text not null default '',
  city          text not null default '',
  latitude      text not null default '',
  longitude     text not null default '',
  timezone      text not null default '',
  device_type   text not null default '',
  os            text not null default '',
  browser       text not null default '',
  user_agent    text not null default '',
  reason        text not null default '',
  is_new_ip     boolean not null default false,
  created_at    timestamptz not null default now()
);

create index if not exists security_logs_created_at_idx
  on public.security_logs (created_at desc);

create index if not exists security_logs_event_type_created_at_idx
  on public.security_logs (event_type, created_at desc);

create index if not exists security_logs_username_created_at_idx
  on public.security_logs (lower(username), created_at desc);

create index if not exists security_logs_ip_address_created_at_idx
  on public.security_logs (ip_address, created_at desc);

alter table public.security_logs enable row level security;

-- Matches existing app tables while SUPABASE_SERVICE_ROLE_KEY uses anon fallback;
-- revoke anon grants once a real service_role key is configured in env.
grant select, insert on public.security_logs to anon, authenticated;
grant usage, select on sequence public.security_logs_id_seq to anon, authenticated;

create policy "service_role_all_security_logs"
  on public.security_logs
  for all
  to service_role
  using (true)
  with check (true);

create policy "anon_select_security_logs"
  on public.security_logs
  for select
  to anon
  using (true);

create policy "anon_insert_security_logs"
  on public.security_logs
  for insert
  to anon
  with check (true);
