-- =====================================================================
-- Modul 1: Fondasi
-- Organisasi (unit, profil, peran), helper RLS, dan audit log berantai hash.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Skema
-- ---------------------------------------------------------------------
create schema if not exists private;
create schema if not exists audit;

revoke all on schema private from public;
revoke all on schema audit from public;
grant usage on schema private to authenticated, service_role;
grant usage on schema audit to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Tipe
-- ---------------------------------------------------------------------
create type public.unit_level as enum (
  'unit_kerja', 'instalasi', 'bagian_bidang', 'komite', 'direksi'
);

-- ---------------------------------------------------------------------
-- Utilitas
-- ---------------------------------------------------------------------
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- Unit kerja (hierarki)
-- path = daftar id leluhur sampai dirinya sendiri, mis. {direksi, bidang, instalasi}.
-- Unit induk "mencakup" unit X bila id induk ada di X.path.
-- ---------------------------------------------------------------------
create table public.units (
  id          uuid primary key default gen_random_uuid(),
  parent_id   uuid references public.units (id) on delete restrict,
  level       public.unit_level not null,
  code        text not null,
  name        text not null,
  path        uuid[] not null default '{}',
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint units_code_format check (code ~ '^[A-Z0-9][A-Z0-9.-]{0,31}$'),
  constraint units_name_not_blank check (length(btrim(name)) > 0),
  constraint units_not_own_parent check (parent_id is null or parent_id <> id)
);

create unique index units_code_key on public.units (code);
create index units_parent_id_idx on public.units (parent_id);
create index units_path_gin on public.units using gin (path);

comment on table public.units is 'Hierarki organisasi: unit kerja, instalasi, bagian/bidang, komite, direksi.';
comment on column public.units.path is 'Id leluhur dari akar sampai unit ini (termasuk dirinya).';

create or replace function private.units_set_path()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  parent_path uuid[];
begin
  if new.parent_id is null then
    new.path := array[new.id];
  else
    select u.path into parent_path from public.units u where u.id = new.parent_id;
    if parent_path is null then
      raise exception 'Unit induk tidak ditemukan' using errcode = 'foreign_key_violation';
    end if;
    if new.id = any (parent_path) then
      raise exception 'Hierarki unit tidak boleh melingkar' using errcode = 'check_violation';
    end if;
    new.path := parent_path || new.id;
  end if;
  return new;
end;
$$;

create trigger units_set_path
  before insert or update of parent_id on public.units
  for each row execute function private.units_set_path();

-- Saat unit dipindah, perbarui path seluruh turunannya.
create or replace function private.units_cascade_path()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.path is distinct from old.path then
    update public.units d
       set path = new.path || d.path[array_position(d.path, new.id) + 1 :]
     where new.id = any (d.path)
       and d.id <> new.id;
  end if;
  return null;
end;
$$;

create trigger units_cascade_path
  after update of parent_id on public.units
  for each row execute function private.units_cascade_path();

create trigger units_set_updated_at
  before update on public.units
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------
-- Profil pengguna (1:1 dengan auth.users)
-- ---------------------------------------------------------------------
create table public.profiles (
  id                uuid primary key references auth.users (id) on delete restrict,
  email             text not null,
  full_name         text not null,
  nip               text,
  jabatan           text,
  phone             text,
  unit_id           uuid references public.units (id) on delete restrict,
  external_subject  text,
  is_active         boolean not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint profiles_full_name_not_blank check (length(btrim(full_name)) > 0)
);

create unique index profiles_email_key on public.profiles (lower(email));
create unique index profiles_nip_key on public.profiles (nip) where nip is not null;
create unique index profiles_external_subject_key on public.profiles (external_subject)
  where external_subject is not null;
create index profiles_unit_id_idx on public.profiles (unit_id);

comment on column public.profiles.external_subject is 'Pengenal dari penyedia SSO (diisi saat SSO diaktifkan).';

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

-- Profil dibuat otomatis saat akun Auth dibuat (oleh Edge Function admin-users).
create or replace function private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, nip, jabatan, unit_id)
  values (
    new.id,
    new.email,
    coalesce(nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''), new.email),
    nullif(btrim(new.raw_user_meta_data ->> 'nip'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'jabatan'), ''),
    nullif(new.raw_user_meta_data ->> 'unit_id', '')::uuid
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_auth_user();

-- ---------------------------------------------------------------------
-- Peran
-- ---------------------------------------------------------------------
create table public.roles (
  code         text primary key,
  name         text not null,
  description  text not null,
  requires_mfa boolean not null default false
);

insert into public.roles (code, name, description, requires_mfa) values
  ('admin_pusat',    'Admin Pusat',     'Mengatur unit, pengguna, peran, izin akses, dan dapat melihat seluruh rapat.', true),
  ('simrs',          'Petugas SIMRS',   'Mengelola retensi dan pemusnahan arsip serta membaca audit log.',              true),
  ('penyelenggara',  'Penyelenggara',   'Membuat rapat dan mengirim undangan untuk unitnya.',                           false),
  ('notulis',        'Notulis',         'Menyusun notulen, mengunggah lampiran dan foto.',                              false),
  ('pimpinan_rapat', 'Pimpinan Rapat',  'Mengesahkan notulen dan berita acara rapat yang dipimpinnya.',                 false),
  ('peserta',        'Peserta',         'Peserta rapat internal.',                                                      false);

create table public.user_roles (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete restrict,
  role_code   text not null references public.roles (code) on delete restrict,
  unit_id     uuid references public.units (id) on delete restrict,
  granted_by  uuid references public.profiles (id) on delete restrict,
  valid_from  timestamptz not null default now(),
  valid_to    timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint user_roles_valid_range check (valid_to is null or valid_to > valid_from),
  constraint user_roles_global_roles check (
    role_code not in ('admin_pusat', 'simrs') or unit_id is null
  )
);

create unique index user_roles_unique on public.user_roles (user_id, role_code, unit_id) nulls not distinct;
create index user_roles_role_unit_idx on public.user_roles (role_code, unit_id);
create index user_roles_user_idx on public.user_roles (user_id);

comment on column public.user_roles.unit_id is 'Lingkup peran. Null = berlaku global (wajib null untuk admin_pusat dan simrs).';

create trigger user_roles_set_updated_at
  before update on public.user_roles
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------
-- Helper RLS (security definer agar tidak memicu RLS rekursif)
-- ---------------------------------------------------------------------
create or replace function private.current_unit_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.unit_id from public.profiles p where p.id = auth.uid() and p.is_active
$$;

create or replace function private.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active)
$$;

create or replace function private.has_role(p_role text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.user_roles ur
      join public.profiles p on p.id = ur.user_id
     where ur.user_id = auth.uid()
       and p.is_active
       and ur.role_code = p_role
       and ur.valid_from <= now()
       and (ur.valid_to is null or ur.valid_to > now())
  )
$$;

-- Peran berlaku untuk unit p_unit bila global, atau diberikan pada unit itu / unit induknya.
create or replace function private.has_role_in_unit(p_role text, p_unit uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.user_roles ur
      join public.profiles p on p.id = ur.user_id
     where ur.user_id = auth.uid()
       and p.is_active
       and ur.role_code = p_role
       and ur.valid_from <= now()
       and (ur.valid_to is null or ur.valid_to > now())
       and (
         ur.unit_id is null
         or ur.unit_id = any ((select u.path from public.units u where u.id = p_unit)::uuid[])
       )
  )
$$;

create or replace function private.has_aal2()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
$$;

-- Admin Pusat dan SIMRS hanya diakui dengan sesi MFA (aal2).
create or replace function private.is_admin()
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.has_role('admin_pusat') and private.has_aal2()
$$;

create or replace function private.is_simrs()
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.has_role('simrs') and private.has_aal2()
$$;

-- Benar bila unit pengguna sama dengan p_unit atau merupakan unit induknya.
create or replace function private.unit_in_scope(p_unit uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.units u
     where u.id = p_unit
       and private.current_unit_id() = any (u.path)
  )
$$;

grant execute on all functions in schema private to authenticated, service_role;
revoke execute on function private.handle_new_auth_user() from authenticated;

-- ---------------------------------------------------------------------
-- Audit log (append-only, berantai hash)
-- ---------------------------------------------------------------------
create sequence audit.audit_logs_id_seq as bigint;

create table audit.audit_logs (
  id           bigint primary key,
  occurred_at  timestamptz not null default clock_timestamp(),
  actor_id     uuid,
  actor_role   text,
  action       text not null,
  entity_type  text not null,
  entity_id    text,
  meeting_id   uuid,
  old_data     jsonb,
  new_data     jsonb,
  ip           text,
  user_agent   text,
  request_id   text,
  prev_hash    text,
  row_hash     text not null,
  constraint audit_logs_action_check check (action in (
    'view', 'download', 'create', 'update', 'delete', 'approve', 'reject', 'sign',
    'export', 'print', 'grant', 'revoke', 'destroy', 'login', 'logout', 'mfa'
  ))
);

alter sequence audit.audit_logs_id_seq owned by audit.audit_logs.id;

create index audit_logs_entity_idx on audit.audit_logs (entity_type, entity_id);
create index audit_logs_actor_idx on audit.audit_logs (actor_id, occurred_at desc);
create index audit_logs_meeting_idx on audit.audit_logs (meeting_id) where meeting_id is not null;
create index audit_logs_occurred_idx on audit.audit_logs (occurred_at desc);

comment on table audit.audit_logs is 'Jejak audit append-only. Setiap baris memuat hash baris sebelumnya.';

create or replace function audit.compute_hash(r audit.audit_logs)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(
    sha256(convert_to(
      coalesce(r.prev_hash, '') || '|' ||
      r.id::text || '|' ||
      to_char(r.occurred_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' ||
      coalesce(r.actor_id::text, '') || '|' ||
      coalesce(r.actor_role, '') || '|' ||
      r.action || '|' ||
      r.entity_type || '|' ||
      coalesce(r.entity_id, '') || '|' ||
      coalesce(r.meeting_id::text, '') || '|' ||
      coalesce(r.old_data::text, '') || '|' ||
      coalesce(r.new_data::text, '') || '|' ||
      coalesce(r.ip, '') || '|' ||
      coalesce(r.user_agent, ''),
      'UTF8'
    )),
    'hex'
  )
$$;

-- Penomoran dan rantai hash diserialkan dengan advisory lock sampai transaksi selesai,
-- sehingga urutan id = urutan rantai.
create or replace function audit.tg_chain()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('audit.audit_logs.chain'));
  new.id := nextval('audit.audit_logs_id_seq');
  new.occurred_at := clock_timestamp();
  select l.row_hash into new.prev_hash
    from audit.audit_logs l
   order by l.id desc
   limit 1;
  new.row_hash := audit.compute_hash(new);
  return new;
end;
$$;

create trigger audit_logs_chain
  before insert on audit.audit_logs
  for each row execute function audit.tg_chain();

create or replace function audit.tg_block_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Audit log tidak boleh diubah atau dihapus' using errcode = 'insufficient_privilege';
end;
$$;

create trigger audit_logs_no_update
  before update or delete on audit.audit_logs
  for each row execute function audit.tg_block_change();

create trigger audit_logs_no_truncate
  before truncate on audit.audit_logs
  for each statement execute function audit.tg_block_change();

-- Konteks permintaan dari PostgREST (IP dan user agent), aman bila tidak ada.
create or replace function audit.request_header(p_name text)
returns text
language sql
stable
set search_path = ''
as $$
  select nullif(current_setting('request.headers', true), '')::jsonb ->> p_name
$$;

create or replace function audit.write(
  p_action      text,
  p_entity_type text,
  p_entity_id   text,
  p_meeting_id  uuid default null,
  p_old         jsonb default null,
  p_new         jsonb default null,
  p_actor_id    uuid default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  insert into audit.audit_logs (
    actor_id, actor_role, action, entity_type, entity_id, meeting_id,
    old_data, new_data, ip, user_agent, request_id, row_hash
  ) values (
    coalesce(p_actor_id, auth.uid()),
    coalesce(auth.jwt() ->> 'role', current_user),
    p_action, p_entity_type, p_entity_id, p_meeting_id,
    p_old, p_new,
    btrim(split_part(coalesce(audit.request_header('x-forwarded-for'), ''), ',', 1)),
    audit.request_header('user-agent'),
    audit.request_header('x-request-id'),
    'pending'
  )
  returning id into v_id;
  return v_id;
end;
$$;

-- Trigger generik: catat create/update/delete baris tabel bisnis.
create or replace function audit.tg_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old);
begin
  if tg_op = 'UPDATE' and v_old = v_new then
    return null;
  end if;
  perform audit.write(
    case tg_op when 'INSERT' then 'create' when 'UPDATE' then 'update' else 'delete' end,
    tg_table_name,
    v_row ->> 'id',
    nullif(v_row ->> 'meeting_id', '')::uuid,
    v_old,
    v_new
  );
  return null;
end;
$$;

create trigger units_audit
  after insert or update or delete on public.units
  for each row execute function audit.tg_row_change();

create trigger profiles_audit
  after insert or update or delete on public.profiles
  for each row execute function audit.tg_row_change();

create trigger user_roles_audit
  after insert or update or delete on public.user_roles
  for each row execute function audit.tg_row_change();

-- Verifikasi rantai: kembalikan id baris pertama yang rusak (null = utuh).
create or replace function audit.verify_chain()
returns table (checked bigint, first_broken_id bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r audit.audit_logs;
  v_prev text := null;
  v_count bigint := 0;
begin
  for r in select * from audit.audit_logs order by id loop
    v_count := v_count + 1;
    if r.prev_hash is distinct from v_prev or r.row_hash <> audit.compute_hash(r) then
      checked := v_count;
      first_broken_id := r.id;
      return next;
      return;
    end if;
    v_prev := r.row_hash;
  end loop;
  checked := v_count;
  first_broken_id := null;
  return next;
end;
$$;

-- Hak akses audit: hanya baca lewat RLS; tulis hanya lewat fungsi.
revoke all on all tables in schema audit from public, anon, authenticated;
revoke all on all sequences in schema audit from public, anon, authenticated;
revoke all on all functions in schema audit from public, anon, authenticated;
grant select on audit.audit_logs to authenticated;
grant select, insert on audit.audit_logs to service_role;
grant usage on sequence audit.audit_logs_id_seq to service_role;

alter table audit.audit_logs enable row level security;

create policy audit_logs_select on audit.audit_logs
  for select to authenticated
  using (private.is_admin() or private.is_simrs());

create policy audit_logs_insert_service on audit.audit_logs
  for insert to service_role
  with check (true);

-- Pembungkus di skema public (diekspos API).
create or replace function public.write_audit(
  p_action      text,
  p_entity_type text,
  p_entity_id   text,
  p_meeting_id  uuid default null,
  p_detail      jsonb default null,
  p_actor_id    uuid default null
)
returns bigint
language sql
security definer
set search_path = ''
as $$
  select audit.write(p_action, p_entity_type, p_entity_id, p_meeting_id, null, p_detail, p_actor_id)
$$;

revoke execute on function public.write_audit(text, text, text, uuid, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.write_audit(text, text, text, uuid, jsonb, uuid) to service_role;

create or replace function public.verify_audit_chain()
returns table (checked bigint, first_broken_id bigint)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (private.is_admin() or private.is_simrs()) then
    raise exception 'Hanya Admin Pusat atau SIMRS' using errcode = 'insufficient_privilege';
  end if;
  return query select * from audit.verify_chain();
end;
$$;

revoke execute on function public.verify_audit_chain() from public, anon;
grant execute on function public.verify_audit_chain() to authenticated, service_role;

-- Tampilan audit untuk UI (tunduk RLS tabel dasar karena security_invoker).
create view public.audit_log_view
with (security_invoker = true)
as
select l.id, l.occurred_at, l.actor_id, p.full_name as actor_name, l.actor_role,
       l.action, l.entity_type, l.entity_id, l.meeting_id, l.old_data, l.new_data,
       l.ip, l.user_agent
  from audit.audit_logs l
  left join public.profiles p on p.id = l.actor_id;

revoke all on public.audit_log_view from anon;
grant select on public.audit_log_view to authenticated;

-- ---------------------------------------------------------------------
-- RLS tabel organisasi
-- ---------------------------------------------------------------------
alter table public.units enable row level security;
alter table public.profiles enable row level security;
alter table public.roles enable row level security;
alter table public.user_roles enable row level security;

revoke all on public.units, public.profiles, public.roles, public.user_roles from anon;
revoke delete, truncate on public.units, public.profiles, public.roles, public.user_roles from authenticated;
revoke insert, update on public.roles from authenticated;

-- units: semua pengguna aktif boleh membaca; hanya Admin Pusat yang mengubah.
create policy units_select on public.units
  for select to authenticated
  using (private.is_active_user());

create policy units_insert on public.units
  for insert to authenticated
  with check (private.is_admin());

create policy units_update on public.units
  for update to authenticated
  using (private.is_admin())
  with check (private.is_admin());

-- roles: daftar tetap, baca saja.
create policy roles_select on public.roles
  for select to authenticated
  using (true);

-- profiles: direktori pegawai untuk pengguna aktif; ubah hanya Admin Pusat.
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = auth.uid() or private.is_active_user());

create policy profiles_insert on public.profiles
  for insert to authenticated
  with check (private.is_admin());

create policy profiles_update on public.profiles
  for update to authenticated
  using (private.is_admin())
  with check (private.is_admin());

-- user_roles: pengguna melihat perannya sendiri; Admin Pusat/SIMRS melihat semua.
create policy user_roles_select on public.user_roles
  for select to authenticated
  using (user_id = auth.uid() or private.is_admin() or private.is_simrs());

create policy user_roles_insert on public.user_roles
  for insert to authenticated
  with check (private.is_admin() and granted_by = auth.uid());

create policy user_roles_update on public.user_roles
  for update to authenticated
  using (private.is_admin())
  with check (private.is_admin());

-- ---------------------------------------------------------------------
-- RPC untuk klien
-- ---------------------------------------------------------------------
-- Ringkasan sesi untuk UI: peran aktif dan apakah MFA wajib.
create or replace function public.my_access()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'user_id', p.id,
    'full_name', p.full_name,
    'unit_id', p.unit_id,
    'unit_name', u.name,
    'is_active', p.is_active,
    'roles', coalesce((
      select jsonb_agg(jsonb_build_object('role', ur.role_code, 'unit_id', ur.unit_id) order by ur.role_code)
        from public.user_roles ur
       where ur.user_id = p.id
         and ur.valid_from <= now()
         and (ur.valid_to is null or ur.valid_to > now())
    ), '[]'::jsonb),
    'mfa_required', exists (
      select 1
        from public.user_roles ur
        join public.roles r on r.code = ur.role_code
       where ur.user_id = p.id
         and r.requires_mfa
         and ur.valid_from <= now()
         and (ur.valid_to is null or ur.valid_to > now())
    ),
    'aal', coalesce(auth.jwt() ->> 'aal', 'aal1')
  )
  from public.profiles p
  left join public.units u on u.id = p.unit_id
  where p.id = auth.uid()
$$;

revoke execute on function public.my_access() from public, anon;
grant execute on function public.my_access() to authenticated;

-- Cabut peran (tidak menghapus baris, hanya mengakhiri masa berlaku).
create or replace function public.revoke_user_role(p_user_role_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Hanya Admin Pusat' using errcode = 'insufficient_privilege';
  end if;
  update public.user_roles
     set valid_to = now()
   where id = p_user_role_id
     and (valid_to is null or valid_to > now());
end;
$$;

revoke execute on function public.revoke_user_role(uuid) from public, anon;
grant execute on function public.revoke_user_role(uuid) to authenticated;

-- Catat peristiwa autentikasi (masuk, keluar, verifikasi MFA) oleh pengguna sendiri.
create or replace function public.log_auth_event(p_action text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Belum masuk' using errcode = 'insufficient_privilege';
  end if;
  if p_action not in ('login', 'logout', 'mfa') then
    raise exception 'Aksi tidak dikenal: %', p_action using errcode = 'invalid_parameter_value';
  end if;
  perform audit.write(p_action, 'auth', auth.uid()::text, null, null,
                      jsonb_build_object('aal', coalesce(auth.jwt() ->> 'aal', 'aal1')));
end;
$$;

revoke execute on function public.log_auth_event(text) from public, anon;
grant execute on function public.log_auth_event(text) to authenticated;

-- Dipakai Edge Function untuk memastikan pemanggil adalah Admin Pusat bersesi MFA.
create or replace function public.current_user_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_admin()
$$;

revoke execute on function public.current_user_is_admin() from public, anon;
grant execute on function public.current_user_is_admin() to authenticated;

-- Peran yang sedang berlaku (tunduk RLS user_roles).
create view public.active_user_roles
with (security_invoker = true)
as
select ur.id, ur.user_id, ur.role_code, ur.unit_id, ur.granted_by, ur.valid_from, ur.valid_to
  from public.user_roles ur
 where ur.valid_from <= now()
   and (ur.valid_to is null or ur.valid_to > now());

revoke all on public.active_user_roles from anon;
grant select on public.active_user_roles to authenticated;
