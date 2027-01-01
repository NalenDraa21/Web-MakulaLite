-- =====================================================================
-- Skema Supabase untuk MakulaLite (website pendamping TA). SATU berkas untuk semuanya.
-- Cara pakai: Supabase > SQL Editor > New query > tempel seluruh isi berkas ini > Run.
-- Aman dijalankan ulang kapan saja. Tidak memakai kunci service role.
--
-- Isi:
--   1. profiles            nama, email, peran, waktu login, status blokir
--   2. audit_log           catatan perubahan admin (hanya bisa ditambah, tidak bisa diubah atau dihapus dari browser)
--   3. site_config         konfigurasi eksperimen dan pustaka yang bisa diedit admin
--   4. model_settings      status, versi, dan tampil atau tidaknya tiap model di demo
--   5. sample_settings     tampil atau tidaknya tiap gambar contoh
--   6. usage_stats         statistik pemakaian (tanpa identitas)
--   7. feedback            kotak masukan dari guest
--   8. fungsi admin        ubah peran, blokir, hapus, ekspor data pengguna, ringkasan statistik
--   9. super admin         peran super_admin, hapus log audit, data contoh statistik (bagian paling bawah)
-- =====================================================================

-- Sisa dari versi awal (tabel riwayat model sekarang diganti audit_log).
drop table if exists public.model_history;

-- =====================================================================
-- 1. Profil
-- =====================================================================
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  nama        text not null default '' check (char_length(nama) <= 80),
  email       text not null,
  role        text not null default 'guest' check (role in ('guest', 'admin')),
  last_login  timestamptz,
  blocked     boolean not null default false
);
alter table public.profiles enable row level security;

-- Cek peran di sisi server. security definer supaya tidak terkena RLS tabel profiles.
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and not blocked);
$$;

-- Profil dibuat otomatis saat daftar. Peran selalu guest, apa pun yang dikirim browser.
-- Pendaftaran ditolak jika persetujuan privasi tidak dikirim.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.raw_user_meta_data ->> 'consent', '') <> 'true' then
    raise exception 'consent_required';
  end if;
  insert into public.profiles (id, nama, email)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'nama', ''), 80), new.email);
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Penjaga tambahan: selain admin, id, email, peran, dan status blokir tidak bisa berubah.
-- Perubahan lewat SQL Editor (auth.uid() kosong) tetap diizinkan.
create or replace function public.guard_profile_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    new.id := old.id; new.email := old.email; new.role := old.role; new.blocked := old.blocked;
  end if;
  return new;
end;
$$;
drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_profile_update();

-- Catat waktu login memakai jam server.
create or replace function public.touch_login()
returns void language sql security definer set search_path = public as $$
  update public.profiles set last_login = now() where id = auth.uid();
$$;

-- Guest menghapus akunnya sendiri. Profil dan masukannya ikut terhapus (on delete cascade).
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if public.is_admin() then raise exception 'admin_cannot_self_delete'; end if;
  perform set_config('app.erasing', '1', true);
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (nama, last_login) on public.profiles to authenticated;

drop policy if exists "profil: baca milik sendiri" on public.profiles;
create policy "profil: baca milik sendiri" on public.profiles
  for select to authenticated using (id = auth.uid());
drop policy if exists "profil: admin baca semua" on public.profiles;
create policy "profil: admin baca semua" on public.profiles
  for select to authenticated using (public.is_admin());
drop policy if exists "profil: ubah milik sendiri" on public.profiles;
create policy "profil: ubah milik sendiri" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
-- Tidak ada kebijakan insert dan delete untuk pengguna. Profil dibuat oleh trigger dan dihapus lewat fungsi.

-- =====================================================================
-- 2. Log audit. Ditulis hanya oleh fungsi dan trigger di bawah, jadi tidak bisa dipalsukan dari browser.
-- =====================================================================
create table if not exists public.audit_log (
  id           bigint generated always as identity primary key,
  created_at   timestamptz not null default now(),
  admin_id     uuid references auth.users (id) on delete set null,
  admin_email  text,
  entity       text not null check (char_length(entity) <= 30),
  action       text not null check (char_length(action) <= 60),
  target       text check (char_length(target) <= 120),
  detail       text check (char_length(detail) <= 1000)
);
create index if not exists audit_log_created_at_idx on public.audit_log (created_at desc);
alter table public.audit_log enable row level security;

create or replace function public.write_audit(p_entity text, p_action text, p_target text, p_detail text)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log (admin_id, admin_email, entity, action, target, detail)
  values (auth.uid(), (select email from public.profiles where id = auth.uid()),
          left(p_entity, 30), left(p_action, 60), left(p_target, 120), left(p_detail, 1000));
end;
$$;

-- Trigger generik: mencatat insert, update (hanya kolom yang berubah), dan delete.
-- Argumen: nama kolom kunci dan nama entitas.
create or replace function public.audit_row()
returns trigger language plpgsql security definer set search_path = public as $$
declare pk text := tg_argv[0]; ent text := tg_argv[1]; diff text;
begin
  if tg_op = 'DELETE' then
    perform public.write_audit(ent, 'delete', to_jsonb(old) ->> pk, to_jsonb(old)::text);
    return old;
  elsif tg_op = 'INSERT' then
    perform public.write_audit(ent, 'insert', to_jsonb(new) ->> pk, to_jsonb(new)::text);
    return new;
  end if;
  select string_agg(n.key || ': ' || coalesce(o.value::text, 'null') || ' menjadi ' || n.value::text, ', ')
    into diff
  from jsonb_each(to_jsonb(new)) n
  left join jsonb_each(to_jsonb(old)) o on o.key = n.key
  where n.value is distinct from o.value and n.key not in ('updated_at', 'updated_by');
  if diff is not null then perform public.write_audit(ent, 'update', to_jsonb(new) ->> pk, diff); end if;
  return new;
end;
$$;

-- Email disamarkan di log untuk penghapusan akun, supaya log tidak menyimpan data yang diminta untuk dihapus.
create or replace function public.mask_email(p text)
returns text language sql immutable as $$
  select case when p is null then null else left(split_part(p, '@', 1), 2) || '***@' || split_part(p, '@', 2) end;
$$;

-- Admin boleh menambah catatan manual (misalnya saat mengganti file model di repo).
create or replace function public.admin_log(p_entity text, p_action text, p_target text, p_detail text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  perform public.write_audit(p_entity, p_action, p_target, p_detail);
end;
$$;

revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;
drop policy if exists "audit: admin membaca" on public.audit_log;
create policy "audit: admin membaca" on public.audit_log for select to authenticated using (public.is_admin());

-- =====================================================================
-- 3 sampai 5. Pengaturan yang bisa diedit admin tanpa deploy ulang.
--    Dibaca siapa saja karena situs memerlukannya tanpa login. Isinya tidak sensitif.
-- =====================================================================
create table if not exists public.site_config (
  key         text primary key check (char_length(key) between 1 and 40),
  value       jsonb not null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users (id) on delete set null
);
create table if not exists public.model_settings (
  model_id    text primary key check (char_length(model_id) between 1 and 40),
  enabled     boolean not null default true,
  status      text check (status in ('active', 'dummy')),
  version     text check (char_length(version) <= 40),
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users (id) on delete set null
);
create table if not exists public.sample_settings (
  sample_id   text primary key check (char_length(sample_id) between 1 and 40),
  enabled     boolean not null default true,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users (id) on delete set null
);

do $$
declare r record;
begin
  for r in select * from (values
    ('site_config', 'key', 'config'), ('model_settings', 'model_id', 'model'), ('sample_settings', 'sample_id', 'sample')
  ) as v(tbl, pk, ent)
  loop
    execute format('alter table public.%I enable row level security', r.tbl);
    execute format('revoke all on public.%I from anon, authenticated', r.tbl);
    execute format('grant select on public.%I to anon, authenticated', r.tbl);
    execute format('grant insert, update, delete on public.%I to authenticated', r.tbl);
    execute format('drop policy if exists "baca: semua" on public.%I', r.tbl);
    execute format('create policy "baca: semua" on public.%I for select to anon, authenticated using (true)', r.tbl);
    execute format('drop policy if exists "tulis: admin" on public.%I', r.tbl);
    execute format('create policy "tulis: admin" on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', r.tbl);
    execute format('drop trigger if exists audit_%I on public.%I', r.tbl, r.tbl);
    execute format('create trigger audit_%I after insert or update or delete on public.%I for each row execute function public.audit_row(%L, %L)', r.tbl, r.tbl, r.pk, r.ent);
  end loop;
end;
$$;

-- =====================================================================
-- 6. Statistik pemakaian
--    Hanya hitungan: waktu, model, kelas prediksi, waktu inferensi. Tanpa identitas gambar atau pengguna.
--    Demo boleh dipakai tanpa login, jadi insert terbuka. Isinya dibatasi constraint tabel.
--    Keterbatasan: siapa pun yang tahu kunci anon bisa mengirim data palsu.
-- =====================================================================
create table if not exists public.usage_stats (
  id               bigint generated always as identity primary key,
  created_at       timestamptz not null default now(),
  model            text not null check (char_length(model) between 1 and 40),
  predicted_class  text not null check (predicted_class in ('non_amd', 'early_amd', 'int_late_amd')),
  inference_ms     integer check (inference_ms between 0 and 600000)
);
create index if not exists usage_stats_created_at_idx on public.usage_stats (created_at);
alter table public.usage_stats enable row level security;
revoke all on public.usage_stats from anon, authenticated;
grant insert on public.usage_stats to anon, authenticated;
grant select on public.usage_stats to authenticated;
drop policy if exists "statistik: siapa pun boleh menambah" on public.usage_stats;
create policy "statistik: siapa pun boleh menambah" on public.usage_stats
  for insert to anon, authenticated with check (true);
drop policy if exists "statistik: hanya admin membaca" on public.usage_stats;
create policy "statistik: hanya admin membaca" on public.usage_stats
  for select to authenticated using (public.is_admin());

-- =====================================================================
-- 7. Kotak masukan dari guest (harus login). Maksimal 5 pesan per jam per pengguna.
-- =====================================================================
create table if not exists public.feedback (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  category    text not null default 'saran' check (category in ('saran', 'masalah', 'lainnya')),
  message     text not null check (char_length(message) between 5 and 1000),
  status      text not null default 'baru' check (status in ('baru', 'dibaca', 'selesai'))
);
create index if not exists feedback_created_at_idx on public.feedback (created_at desc);
alter table public.feedback enable row level security;

create or replace function public.feedback_rate_limit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.feedback where user_id = new.user_id and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'rate_limited';
  end if;
  return new;
end;
$$;
drop trigger if exists feedback_limit on public.feedback;
create trigger feedback_limit before insert on public.feedback
  for each row execute function public.feedback_rate_limit();

-- Log masukan hanya mencatat id, kategori, dan status. Isi pesan tidak pernah masuk log.
-- Saat sebuah akun dihapus, masukannya ikut terhapus tanpa membanjiri log (penanda app.erasing).
create or replace function public.audit_feedback()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.erasing', true), '') = '1' then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;
  if tg_op = 'DELETE' then
    perform public.write_audit('feedback', 'delete', old.id::text, 'kategori ' || old.category || ', status ' || old.status);
    return old;
  end if;
  if new.status is distinct from old.status then
    perform public.write_audit('feedback', 'status', new.id::text, 'status ' || old.status || ' menjadi ' || new.status);
  end if;
  return new;
end;
$$;
drop trigger if exists audit_feedback on public.feedback;
create trigger audit_feedback after update or delete on public.feedback
  for each row execute function public.audit_feedback();

revoke all on public.feedback from anon, authenticated;
grant select on public.feedback to authenticated;
grant insert (user_id, category, message) on public.feedback to authenticated;
grant update (status) on public.feedback to authenticated;
grant delete on public.feedback to authenticated;

drop policy if exists "masukan: baca milik sendiri" on public.feedback;
create policy "masukan: baca milik sendiri" on public.feedback for select to authenticated using (user_id = auth.uid());
drop policy if exists "masukan: admin baca semua" on public.feedback;
create policy "masukan: admin baca semua" on public.feedback for select to authenticated using (public.is_admin());
drop policy if exists "masukan: kirim sendiri" on public.feedback;
create policy "masukan: kirim sendiri" on public.feedback for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and not p.blocked));
drop policy if exists "masukan: admin ubah" on public.feedback;
create policy "masukan: admin ubah" on public.feedback for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "masukan: admin hapus" on public.feedback;
create policy "masukan: admin hapus" on public.feedback for delete to authenticated using (public.is_admin());

-- =====================================================================
-- 8. Fungsi admin. Tiap fungsi mengecek is_admin() sendiri dan menulis log audit.
-- =====================================================================
create or replace function public.admin_set_role(target uuid, new_role text)
returns void language plpgsql security definer set search_path = public as $$
declare old_role text; mail text;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if target = auth.uid() then raise exception 'cannot_change_self'; end if;
  if new_role not in ('guest', 'admin') then raise exception 'invalid_role'; end if;
  select role, email into old_role, mail from public.profiles where id = target;
  if not found then raise exception 'not_found'; end if;
  update public.profiles set role = new_role where id = target;
  perform public.write_audit('user', 'role', mail, 'role ' || old_role || ' menjadi ' || new_role);
end;
$$;

create or replace function public.admin_set_blocked(target uuid, flag boolean)
returns void language plpgsql security definer set search_path = public as $$
declare mail text;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if target = auth.uid() then raise exception 'cannot_change_self'; end if;
  select email into mail from public.profiles where id = target;
  if not found then raise exception 'not_found'; end if;
  update public.profiles set blocked = flag where id = target;
  perform public.write_audit('user', case when flag then 'block' else 'unblock' end, mail, null);
end;
$$;

create or replace function public.admin_delete_user(target uuid)
returns void language plpgsql security definer set search_path = public, auth as $$
declare mail text;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if target = auth.uid() then raise exception 'cannot_change_self'; end if;
  select email into mail from public.profiles where id = target;
  if not found then raise exception 'not_found'; end if;
  perform public.write_audit('user', 'delete', public.mask_email(mail), null);
  perform set_config('app.erasing', '1', true);
  delete from auth.users where id = target;
end;
$$;

-- Hapus data pengguna atas permintaan. Mengembalikan ringkasan, mencatat alasan permintaan di log.
create or replace function public.admin_erase_user(target uuid, note text)
returns jsonb language plpgsql security definer set search_path = public, auth as $$
declare mail text; fb integer;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if target = auth.uid() then raise exception 'cannot_change_self'; end if;
  select email into mail from public.profiles where id = target;
  if not found then raise exception 'not_found'; end if;
  select count(*) into fb from public.feedback where user_id = target;
  perform public.write_audit('user', 'erase', public.mask_email(mail), 'permintaan hapus data. profil 1, masukan ' || fb || '. catatan: ' || coalesce(left(note, 300), '-'));
  perform set_config('app.erasing', '1', true);
  delete from auth.users where id = target;
  return jsonb_build_object('profile', 1, 'feedback', fb);
end;
$$;

-- Salinan data seorang pengguna (profil dan masukan) untuk diberikan kepadanya.
create or replace function public.admin_user_data(target uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare result jsonb; mail text;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  select email into mail from public.profiles where id = target;
  if not found then raise exception 'not_found'; end if;
  select jsonb_build_object(
    'profile', (select to_jsonb(p) - 'id' from public.profiles p where p.id = target),
    'feedback', coalesce((select jsonb_agg(to_jsonb(f) - 'id' - 'user_id' order by f.created_at) from public.feedback f where f.user_id = target), '[]'::jsonb)
  ) into result;
  perform public.write_audit('user', 'export', mail, null);
  return result;
end;
$$;

-- Ringkasan statistik, dihitung di server. Tanggal memakai zona waktu Asia/Jakarta.
create or replace function public.admin_usage_summary(days integer default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare d integer := greatest(1, least(coalesce(days, 30), 365)); since timestamptz := now() - make_interval(days => d);
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  return jsonb_build_object(
    'total',  (select count(*) from public.usage_stats where created_at >= since),
    'avg_ms', (select round(avg(inference_ms)) from public.usage_stats where created_at >= since),
    'per_day', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'count', c) order by day)
      from (select (created_at at time zone 'Asia/Jakarta')::date as day, count(*) as c
            from public.usage_stats where created_at >= since group by 1) x), '[]'::jsonb),
    'per_model', coalesce((select jsonb_agg(jsonb_build_object('model', model, 'count', c, 'avg_ms', a) order by c desc)
      from (select model, count(*) as c, round(avg(inference_ms)) as a
            from public.usage_stats where created_at >= since group by model) x), '[]'::jsonb),
    'per_class', coalesce((select jsonb_agg(jsonb_build_object('class', predicted_class, 'count', c) order by c desc)
      from (select predicted_class, count(*) as c
            from public.usage_stats where created_at >= since group by predicted_class) x), '[]'::jsonb)
  );
end;
$$;

-- Hak eksekusi: fungsi internal tidak bisa dipanggil dari browser, fungsi admin hanya untuk yang sudah login.
revoke all on function public.write_audit(text, text, text, text) from public, anon, authenticated;
revoke all on function public.audit_feedback() from public, anon, authenticated;
revoke all on function public.audit_row() from public, anon, authenticated;
revoke all on function public.is_admin() from public, anon;
revoke all on function public.touch_login() from public, anon;
revoke all on function public.delete_my_account() from public, anon;
revoke all on function public.admin_log(text, text, text, text) from public, anon;
revoke all on function public.admin_set_role(uuid, text) from public, anon;
revoke all on function public.admin_set_blocked(uuid, boolean) from public, anon;
revoke all on function public.admin_delete_user(uuid) from public, anon;
revoke all on function public.admin_erase_user(uuid, text) from public, anon;
revoke all on function public.admin_user_data(uuid) from public, anon;
revoke all on function public.admin_usage_summary(integer) from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.touch_login() to authenticated;
grant execute on function public.delete_my_account() to authenticated;
grant execute on function public.admin_log(text, text, text, text) to authenticated;
grant execute on function public.admin_set_role(uuid, text) to authenticated;
grant execute on function public.admin_set_blocked(uuid, boolean) to authenticated;
grant execute on function public.admin_delete_user(uuid) to authenticated;
grant execute on function public.admin_erase_user(uuid, text) to authenticated;
grant execute on function public.admin_user_data(uuid) to authenticated;
grant execute on function public.admin_usage_summary(integer) to authenticated;

-- =====================================================================
-- Super admin dan hapus log audit
-- =====================================================================
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('guest', 'admin', 'super_admin'));

-- admin dan super admin sama-sama dianggap admin
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and role in ('admin', 'super_admin') and not blocked);
$$;

create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and role = 'super_admin' and not blocked);
$$;
revoke all on function public.is_super_admin() from public, anon;
grant execute on function public.is_super_admin() to authenticated;

-- admin biasa tidak boleh menyentuh akun admin atau super admin
create or replace function public.assert_can_manage(target uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super_admin()
     and exists (select 1 from public.profiles where id = target and role in ('admin', 'super_admin')) then
    raise exception 'forbidden_target';
  end if;
end;
$$;
revoke all on function public.assert_can_manage(uuid) from public, anon, authenticated;

-- ubah peran: hanya super admin
create or replace function public.admin_set_role(target uuid, new_role text)
returns void language plpgsql security definer set search_path = public as $$
declare old_role text; mail text;
begin
  if not public.is_super_admin() then raise exception 'forbidden'; end if;
  if target = auth.uid() then raise exception 'cannot_change_self'; end if;
  if new_role not in ('guest', 'admin', 'super_admin') then raise exception 'invalid_role'; end if;
  select role, email into old_role, mail from public.profiles where id = target;
  if not found then raise exception 'not_found'; end if;
  update public.profiles set role = new_role where id = target;
  perform public.write_audit('user', 'role', mail, 'role ' || old_role || ' menjadi ' || new_role);
end;
$$;

create or replace function public.admin_set_blocked(target uuid, flag boolean)
returns void language plpgsql security definer set search_path = public as $$
declare mail text;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if target = auth.uid() then raise exception 'cannot_change_self'; end if;
  perform public.assert_can_manage(target);
  select email into mail from public.profiles where id = target;
  if not found then raise exception 'not_found'; end if;
  update public.profiles set blocked = flag where id = target;
  perform public.write_audit('user', case when flag then 'block' else 'unblock' end, mail, null);
end;
$$;

create or replace function public.admin_delete_user(target uuid)
returns void language plpgsql security definer set search_path = public, auth as $$
declare mail text;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if target = auth.uid() then raise exception 'cannot_change_self'; end if;
  perform public.assert_can_manage(target);
  select email into mail from public.profiles where id = target;
  if not found then raise exception 'not_found'; end if;
  perform public.write_audit('user', 'delete', public.mask_email(mail), null);
  perform set_config('app.erasing', '1', true);
  delete from auth.users where id = target;
end;
$$;

create or replace function public.admin_erase_user(target uuid, note text)
returns jsonb language plpgsql security definer set search_path = public, auth as $$
declare mail text; fb integer;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if target = auth.uid() then raise exception 'cannot_change_self'; end if;
  perform public.assert_can_manage(target);
  select email into mail from public.profiles where id = target;
  if not found then raise exception 'not_found'; end if;
  select count(*) into fb from public.feedback where user_id = target;
  perform public.write_audit('user', 'erase', public.mask_email(mail),
    'permintaan hapus data. profil 1, masukan ' || fb || '. catatan: ' || coalesce(left(note, 300), '-'));
  perform set_config('app.erasing', '1', true);
  delete from auth.users where id = target;
  return jsonb_build_object('profile', 1, 'feedback', fb);
end;
$$;

-- hapus log audit: hanya super admin. p_days = 0 berarti semua catatan.
-- Penghapusan dicatat sebagai satu entri baru yang tidak ikut terhapus.
create or replace function public.super_clear_audit(p_days integer)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not public.is_super_admin() then raise exception 'forbidden'; end if;
  if p_days is null or p_days < 0 then raise exception 'invalid_days'; end if;
  delete from public.audit_log where created_at < now() - make_interval(days => p_days);
  get diagnostics n = row_count;
  perform public.write_audit('system', 'audit_clear', null,
    n || ' catatan dihapus, lebih lama dari ' || p_days || ' hari');
  return n;
end;
$$;
revoke all on function public.super_clear_audit(integer) from public, anon;
grant execute on function public.super_clear_audit(integer) to authenticated;

-- =====================================================================
-- Data contoh untuk statistik (hanya super admin, lewat tombol di tab Statistik)
-- =====================================================================
alter table public.usage_stats add column if not exists is_dummy boolean not null default false;

-- Klien hanya boleh mengisi tiga kolom ini, jadi tidak ada yang bisa menandai barisnya sendiri sebagai data contoh.
revoke insert on public.usage_stats from anon, authenticated;
grant insert (model, predicted_class, inference_ms) on public.usage_stats to anon, authenticated;

create or replace function public.admin_usage_summary(days integer default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare d integer := greatest(1, least(coalesce(days, 30), 365)); since timestamptz := now() - make_interval(days => d);
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  return jsonb_build_object(
    'total',  (select count(*) from public.usage_stats where created_at >= since),
    'dummy',  (select count(*) from public.usage_stats where created_at >= since and is_dummy),
    'avg_ms', (select round(avg(inference_ms)) from public.usage_stats where created_at >= since),
    'per_day', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'count', c) order by day)
      from (select (created_at at time zone 'Asia/Jakarta')::date as day, count(*) as c
            from public.usage_stats where created_at >= since group by 1) x), '[]'::jsonb),
    'per_model', coalesce((select jsonb_agg(jsonb_build_object('model', model, 'count', c, 'avg_ms', a) order by c desc)
      from (select model, count(*) as c, round(avg(inference_ms)) as a
            from public.usage_stats where created_at >= since group by model) x), '[]'::jsonb),
    'per_class', coalesce((select jsonb_agg(jsonb_build_object('class', predicted_class, 'count', c) order by c desc)
      from (select predicted_class, count(*) as c
            from public.usage_stats where created_at >= since group by predicted_class) x), '[]'::jsonb)
  );
end;
$$;

create or replace function public.super_seed_dummy_stats(p_rows integer default 400)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer := greatest(1, least(coalesce(p_rows, 400), 2000));
begin
  if not public.is_super_admin() then raise exception 'forbidden'; end if;
  insert into public.usage_stats (created_at, model, predicted_class, inference_ms, is_dummy)
  select now() - power(random(), 1.6) * 30 * interval '1 day', m, c,
         (case when m = 'student-baseline' then 70 else 95 end + random() * 70)::int, true
  from (select (array['k1','k2','k3','k4','k4','k4','student-baseline'])[1 + floor(random() * 7)::int] as m,
               (array['non_amd','non_amd','early_amd','early_amd','int_late_amd'])[1 + floor(random() * 5)::int] as c
        from generate_series(1, n)) s;
  perform public.write_audit('system', 'stats_seed', null, n || ' baris data contoh ditambahkan');
  return n;
end;
$$;

create or replace function public.super_clear_dummy_stats()
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not public.is_super_admin() then raise exception 'forbidden'; end if;
  delete from public.usage_stats where is_dummy;
  get diagnostics n = row_count;
  perform public.write_audit('system', 'stats_clear', null, n || ' baris data contoh dihapus');
  return n;
end;
$$;

revoke all on function public.admin_usage_summary(integer) from public, anon;
revoke all on function public.super_seed_dummy_stats(integer) from public, anon;
revoke all on function public.super_clear_dummy_stats() from public, anon;
grant execute on function public.admin_usage_summary(integer) to authenticated;
grant execute on function public.super_seed_dummy_stats(integer) to authenticated;
grant execute on function public.super_clear_dummy_stats() to authenticated;
