-- Catatan percobaan kode yang salah. Hanya bisa diakses Edge Function.
create table if not exists public.quick_login_fail (
  id bigint generated always as identity primary key,
  at timestamptz not null default now()
);
alter table public.quick_login_fail enable row level security;
revoke all on public.quick_login_fail from anon, authenticated;
grant select, insert on public.quick_login_fail to service_role;
grant select on public.profiles to service_role;
