-- =====================================================================
-- Modul 2: Rapat dan undangan
-- Rapat, agenda, peserta, undangan, notifikasi (in-app + antrean email),
-- penomoran otomatis, izin akses, dan helper RLS per rapat.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Tipe
-- ---------------------------------------------------------------------
create type public.meeting_type as enum ('rutin', 'koordinasi', 'komite', 'darurat', 'eksternal');
create type public.security_class as enum ('terbuka', 'rahasia');
create type public.meeting_status as enum (
  'draf', 'terjadwal', 'berlangsung', 'notulensi', 'menunggu_pengesahan',
  'final', 'diarsipkan', 'ditunda', 'dibatalkan'
);
create type public.participant_role as enum (
  'penyelenggara', 'notulis', 'pimpinan_rapat', 'peserta', 'narasumber'
);

-- ---------------------------------------------------------------------
-- Pengaturan aplikasi (diatur Admin Pusat)
-- ---------------------------------------------------------------------
create table public.app_settings (
  key         text primary key,
  value       jsonb not null,
  description text,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles (id)
);

insert into public.app_settings (key, value, description) values
  ('meeting_number_format', '"{UNIT}/RPT/{NNN}/{BULAN}/{TAHUN}"',
   'Format nomor rapat. Token: {UNIT} kode unit, {NNN} nomor urut 3 digit per unit per tahun, {BULAN} bulan romawi, {TAHUN} tahun.');

create trigger app_settings_set_updated_at
  before update on public.app_settings
  for each row execute function private.set_updated_at();

create trigger app_settings_audit
  after insert or update or delete on public.app_settings
  for each row execute function audit.tg_row_change();

-- ---------------------------------------------------------------------
-- Penomoran rapat
-- ---------------------------------------------------------------------
create table public.meeting_number_seq (
  unit_id  uuid not null references public.units (id) on delete restrict,
  year     int not null,
  last_no  int not null default 0,
  primary key (unit_id, year)
);

create or replace function private.roman_month(p_month int)
returns text
language sql
immutable
set search_path = ''
as $$
  select (array['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'])[p_month]
$$;

create or replace function private.next_meeting_number(p_unit uuid, p_at timestamptz)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_local  timestamp := p_at at time zone 'Asia/Jakarta';
  v_year   int := extract(year from v_local);
  v_month  int := extract(month from v_local);
  v_no     int;
  v_code   text;
  v_format text;
begin
  select u.code into v_code from public.units u where u.id = p_unit;
  if v_code is null then
    raise exception 'Unit penyelenggara tidak ditemukan' using errcode = 'foreign_key_violation';
  end if;

  insert into public.meeting_number_seq as s (unit_id, year, last_no)
  values (p_unit, v_year, 1)
  on conflict (unit_id, year) do update set last_no = s.last_no + 1
  returning s.last_no into v_no;

  select s.value #>> '{}' into v_format from public.app_settings s where s.key = 'meeting_number_format';
  v_format := coalesce(v_format, '{UNIT}/RPT/{NNN}/{BULAN}/{TAHUN}');

  return replace(replace(replace(replace(v_format,
           '{UNIT}', v_code),
           '{NNN}', lpad(v_no::text, 3, '0')),
           '{BULAN}', private.roman_month(v_month)),
           '{TAHUN}', v_year::text);
end;
$$;

-- ---------------------------------------------------------------------
-- Rapat
-- ---------------------------------------------------------------------
create table public.meetings (
  id                   uuid primary key default gen_random_uuid(),
  number               text not null,
  title                text not null,
  type                 public.meeting_type not null,
  security_class       public.security_class not null default 'terbuka',
  status               public.meeting_status not null default 'draf',
  unit_id              uuid not null references public.units (id) on delete restrict,
  organizer_id         uuid not null references public.profiles (id) on delete restrict,
  notulis_id           uuid references public.profiles (id) on delete restrict,
  chair_id             uuid references public.profiles (id) on delete restrict,
  start_at             timestamptz not null,
  end_at               timestamptz not null,
  location             text not null,
  online_link          text,
  description          text,
  status_reason        text,
  photo_exempt         boolean not null default false,
  photo_exempt_reason  text,
  photo_exempt_by      uuid references public.profiles (id) on delete restrict,
  held_at              timestamptz,
  archived_at          timestamptz,
  retain_until         date,
  destroy_eligible_at  date,
  deleted_at           timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint meetings_title_not_blank check (length(btrim(title)) > 0),
  constraint meetings_location_not_blank check (length(btrim(location)) > 0),
  constraint meetings_time_range check (end_at > start_at),
  constraint meetings_online_link_https check (online_link is null or online_link ~* '^https://'),
  constraint meetings_photo_exempt_reason check (
    not photo_exempt or (photo_exempt_reason is not null and photo_exempt_by is not null)
  ),
  constraint meetings_status_reason check (
    status not in ('ditunda', 'dibatalkan') or status_reason is not null
  )
);

create unique index meetings_number_key on public.meetings (number);
create index meetings_unit_start_idx on public.meetings (unit_id, start_at desc);
create index meetings_start_idx on public.meetings (start_at);
create index meetings_status_idx on public.meetings (status);
create index meetings_security_idx on public.meetings (security_class);
create index meetings_organizer_idx on public.meetings (organizer_id);
create index meetings_destroy_idx on public.meetings (destroy_eligible_at) where destroy_eligible_at is not null;

create trigger meetings_set_updated_at
  before update on public.meetings
  for each row execute function private.set_updated_at();

create trigger meetings_audit
  after insert or update or delete on public.meetings
  for each row execute function audit.tg_row_change();

-- Unit lain yang ikut menyelenggarakan (rapat lintas unit).
create table public.meeting_units (
  meeting_id  uuid not null references public.meetings (id) on delete cascade,
  unit_id     uuid not null references public.units (id) on delete restrict,
  created_at  timestamptz not null default now(),
  primary key (meeting_id, unit_id)
);

create index meeting_units_unit_idx on public.meeting_units (unit_id);

create table public.meeting_agenda_items (
  id            uuid primary key default gen_random_uuid(),
  meeting_id    uuid not null references public.meetings (id) on delete cascade,
  seq           int not null,
  title         text not null,
  presenter     text,
  duration_min  int,
  created_at    timestamptz not null default now(),
  constraint agenda_title_not_blank check (length(btrim(title)) > 0),
  constraint agenda_seq_positive check (seq > 0),
  constraint agenda_duration_positive check (duration_min is null or duration_min > 0)
);

create unique index meeting_agenda_items_seq_key on public.meeting_agenda_items (meeting_id, seq);

create table public.meeting_participants (
  id            uuid primary key default gen_random_uuid(),
  meeting_id    uuid not null references public.meetings (id) on delete cascade,
  user_id       uuid references public.profiles (id) on delete restrict,
  is_external   boolean generated always as (user_id is null) stored,
  ext_name      text,
  ext_org       text,
  ext_position  text,
  ext_email     text,
  ext_phone     text,
  role          public.participant_role not null default 'peserta',
  created_at    timestamptz not null default now(),
  constraint participants_internal_or_external check (
    (user_id is not null and ext_name is null)
    or (user_id is null and ext_name is not null and length(btrim(ext_name)) > 0)
  ),
  constraint participants_external_role check (
    user_id is not null or role in ('peserta', 'narasumber')
  ),
  constraint participants_ext_email_format check (
    ext_email is null or ext_email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
  )
);

create unique index meeting_participants_user_key on public.meeting_participants (meeting_id, user_id)
  where user_id is not null;
create index meeting_participants_user_idx on public.meeting_participants (user_id);

create trigger meeting_participants_audit
  after insert or update or delete on public.meeting_participants
  for each row execute function audit.tg_row_change();

create trigger meeting_agenda_items_audit
  after insert or update or delete on public.meeting_agenda_items
  for each row execute function audit.tg_row_change();

-- ---------------------------------------------------------------------
-- Undangan dan notifikasi
-- ---------------------------------------------------------------------
create table public.invitations (
  id              uuid primary key default gen_random_uuid(),
  meeting_id      uuid not null references public.meetings (id) on delete cascade,
  participant_id  uuid not null references public.meeting_participants (id) on delete cascade,
  status          text not null default 'antre',
  send_count      int not null default 0,
  last_sent_at    timestamptz,
  last_error      text,
  read_at         timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint invitations_status_check check (status in ('antre', 'terkirim', 'gagal', 'dibaca'))
);

create unique index invitations_participant_key on public.invitations (participant_id);
create index invitations_meeting_status_idx on public.invitations (meeting_id, status);

create trigger invitations_set_updated_at
  before update on public.invitations
  for each row execute function private.set_updated_at();

create table public.notifications (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid references public.profiles (id) on delete cascade,
  email          text,
  channel        text not null,
  type           text not null,
  meeting_id     uuid references public.meetings (id) on delete cascade,
  invitation_id  uuid references public.invitations (id) on delete set null,
  title          text not null,
  body           text not null,
  link           text,
  status         text not null default 'antre',
  scheduled_at   timestamptz not null default now(),
  sent_at        timestamptz,
  read_at        timestamptz,
  attempts       int not null default 0,
  last_error     text,
  dedupe_key     text,
  created_at     timestamptz not null default now(),
  constraint notifications_channel_check check (channel in ('in_app', 'email')),
  constraint notifications_type_check check (type in (
    'undangan', 'perubahan_jadwal', 'pembatalan', 'penundaan', 'pengingat_rapat',
    'notulen_belum_final', 'tindak_lanjut_jatuh_tempo', 'tindak_lanjut_overdue', 'umum'
  )),
  constraint notifications_status_check check (status in ('antre', 'mengirim', 'terkirim', 'gagal')),
  constraint notifications_target check (
    (channel = 'in_app' and user_id is not null) or (channel = 'email' and email is not null)
  ),
  constraint notifications_link_internal check (link is null or link ~ '^/[^/]')
);

create unique index notifications_dedupe_key on public.notifications (dedupe_key) where dedupe_key is not null;
create index notifications_user_unread_idx on public.notifications (user_id, created_at desc)
  where channel = 'in_app';
create index notifications_queue_idx on public.notifications (status, scheduled_at)
  where channel = 'email';

-- ---------------------------------------------------------------------
-- Izin akses khusus (diberikan Admin Pusat). UI permintaan/persetujuan di modul 7.
-- ---------------------------------------------------------------------
create table public.access_permissions (
  id               uuid primary key default gen_random_uuid(),
  meeting_id       uuid references public.meetings (id) on delete cascade,
  unit_id          uuid references public.units (id) on delete restrict,
  grantee_user_id  uuid references public.profiles (id) on delete restrict,
  grantee_unit_id  uuid references public.units (id) on delete restrict,
  scope            text not null,
  status           text not null default 'diminta',
  reason           text not null,
  requested_by     uuid not null references public.profiles (id) on delete restrict,
  decided_by       uuid references public.profiles (id) on delete restrict,
  decided_at       timestamptz,
  decision_note    text,
  valid_until      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint access_permissions_one_target check (num_nonnulls(meeting_id, unit_id) = 1),
  constraint access_permissions_one_grantee check (num_nonnulls(grantee_user_id, grantee_unit_id) = 1),
  constraint access_permissions_scope_check check (
    scope in ('lihat_notulen', 'lihat_lampiran', 'lihat_sensitif', 'ekspor')
  ),
  constraint access_permissions_status_check check (
    status in ('diminta', 'disetujui', 'ditolak', 'dicabut')
  ),
  constraint access_permissions_reason_not_blank check (length(btrim(reason)) > 0),
  constraint access_permissions_decided check (
    status = 'diminta' or (decided_by is not null and decided_at is not null)
  )
);

create index access_permissions_meeting_idx on public.access_permissions (meeting_id, status);
create index access_permissions_user_idx on public.access_permissions (grantee_user_id, status);
create index access_permissions_unit_idx on public.access_permissions (grantee_unit_id, status);

create trigger access_permissions_set_updated_at
  before update on public.access_permissions
  for each row execute function private.set_updated_at();

create trigger access_permissions_audit
  after insert or update or delete on public.access_permissions
  for each row execute function audit.tg_row_change();

-- ---------------------------------------------------------------------
-- Helper RLS per rapat
-- ---------------------------------------------------------------------
create or replace function private.has_grant(p_meeting uuid, p_scope text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.access_permissions ap
      join public.meetings m on m.id = p_meeting
      join public.units mu on mu.id = m.unit_id
     where ap.status = 'disetujui'
       and ap.scope = p_scope
       and (ap.valid_until is null or ap.valid_until > now())
       and (ap.meeting_id = p_meeting or ap.unit_id = any (mu.path))
       and (
         ap.grantee_user_id = auth.uid()
         or (ap.grantee_unit_id is not null and ap.grantee_unit_id = private.current_unit_id())
       )
  )
$$;

create or replace function private.is_participant(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.meeting_participants mp
     where mp.meeting_id = p_meeting and mp.user_id = auth.uid()
  )
$$;

-- Penyelenggara, notulis, atau pimpinan rapat ini.
create or replace function private.is_core(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.meetings m
     where m.id = p_meeting
       and auth.uid() in (m.organizer_id, m.notulis_id, m.chair_id)
  )
$$;

-- Metadata rapat (jadwal, agenda, peserta) dapat dilihat oleh: Admin Pusat, inti rapat,
-- peserta, anggota unit penyelenggara/penyelenggara bersama dan unit induknya, atau pemegang izin.
create or replace function private.can_view_meeting(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_active_user() and exists (
    select 1
      from public.meetings m
     where m.id = p_meeting
       and (m.deleted_at is null or private.is_admin())
       and (
         private.is_admin()
         or auth.uid() in (m.organizer_id, m.notulis_id, m.chair_id)
         or private.unit_in_scope(m.unit_id)
         or private.is_participant(m.id)
         or exists (
           select 1 from public.meeting_units mu
            where mu.meeting_id = m.id and private.unit_in_scope(mu.unit_id)
         )
         or private.has_grant(m.id, 'lihat_notulen')
       )
  )
$$;

-- Boleh mengelola rapat: Admin Pusat, pembuat rapat, atau Penyelenggara pada unit itu/unit induknya.
create or replace function private.can_manage_meeting(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_active_user() and exists (
    select 1
      from public.meetings m
     where m.id = p_meeting
       and m.deleted_at is null
       and (
         private.is_admin()
         or m.organizer_id = auth.uid()
         or private.has_role_in_unit('penyelenggara', m.unit_id)
       )
  )
$$;

-- Rincian rapat masih boleh diubah (sebelum rapat berlangsung).
create or replace function private.meeting_editable(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.meetings m
     where m.id = p_meeting and m.status in ('draf', 'terjadwal', 'ditunda')
  )
$$;

grant execute on all functions in schema private to authenticated, service_role;

-- Status rapat hanya berubah lewat fungsi RPC (yang menyalakan penanda ini).
create or replace function private.meetings_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.number is distinct from old.number or new.unit_id is distinct from old.unit_id
     or new.organizer_id is distinct from old.organizer_id or new.created_at is distinct from old.created_at then
    raise exception 'Nomor, unit penyelenggara, dan pembuat rapat tidak dapat diubah'
      using errcode = 'check_violation';
  end if;
  if (new.status is distinct from old.status
      or new.chair_id is distinct from old.chair_id
      or new.photo_exempt is distinct from old.photo_exempt
      or new.deleted_at is distinct from old.deleted_at)
     and coalesce(current_setting('app.meeting_rpc', true), '') <> 'on' then
    raise exception 'Kolom ini hanya dapat diubah melalui alur resmi aplikasi'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger meetings_guard
  before update on public.meetings
  for each row execute function private.meetings_guard();

-- ---------------------------------------------------------------------
-- Format waktu Indonesia untuk teks notifikasi
-- ---------------------------------------------------------------------
create or replace function private.fmt_waktu(p_at timestamptz)
returns text
language sql
immutable
set search_path = ''
as $$
  select (array['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'])[extract(dow from l)::int + 1]
         || ', ' || extract(day from l)::int || ' '
         || (array['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus',
                   'September','Oktober','November','Desember'])[extract(month from l)::int]
         || ' ' || extract(year from l)::int
         || ' pukul ' || to_char(l, 'HH24.MI') || ' WIB'
    from (select p_at at time zone 'Asia/Jakarta' as l) t
$$;

-- Antrekan notifikasi ke seluruh peserta rapat (in-app untuk internal, email bila ada alamat).
-- Peserta eksternal hanya menerima email tanpa tautan aplikasi.
create or replace function private.notify_participants(
  p_meeting uuid,
  p_type    text,
  p_title   text,
  p_body    text,
  p_dedupe  text
)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int := 0;
  r record;
begin
  for r in
    select mp.id as participant_id, mp.user_id, coalesce(p.email, mp.ext_email) as email,
           i.id as invitation_id
      from public.meeting_participants mp
      left join public.profiles p on p.id = mp.user_id and p.is_active
      left join public.invitations i on i.participant_id = mp.id
     where mp.meeting_id = p_meeting
       and (mp.user_id is null or p.id is not null)
  loop
    if r.user_id is not null then
      insert into public.notifications (user_id, channel, type, meeting_id, invitation_id, title, body, link,
                                        status, sent_at, dedupe_key)
      values (r.user_id, 'in_app', p_type, p_meeting, r.invitation_id, p_title, p_body,
              '/rapat/' || p_meeting, 'terkirim', now(), p_dedupe || ':app:' || r.participant_id)
      on conflict (dedupe_key) where dedupe_key is not null do nothing;
    end if;
    if r.email is not null then
      insert into public.notifications (email, user_id, channel, type, meeting_id, invitation_id, title, body,
                                        link, dedupe_key)
      values (r.email, r.user_id, 'email', p_type, p_meeting, r.invitation_id, p_title, p_body,
              case when r.user_id is not null then '/rapat/' || p_meeting end,
              p_dedupe || ':mail:' || r.participant_id)
      on conflict (dedupe_key) where dedupe_key is not null do nothing;
    end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

create or replace function private.meeting_summary(m public.meetings)
returns text
language sql
stable
set search_path = ''
as $$
  select 'Nomor: ' || m.number || E'\n'
      || 'Waktu: ' || private.fmt_waktu(m.start_at) || ' s.d. ' || to_char(m.end_at at time zone 'Asia/Jakarta', 'HH24.MI') || ' WIB' || E'\n'
      || 'Tempat: ' || m.location
      || coalesce(E'\nTautan daring: ' || m.online_link, '')
$$;

-- Perubahan waktu/tempat setelah undangan terkirim memicu pemberitahuan ke peserta.
create or replace function private.meetings_notify_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'terjadwal' and old.status = 'terjadwal'
     and (new.start_at, new.end_at, new.location, coalesce(new.online_link, ''))
         is distinct from (old.start_at, old.end_at, old.location, coalesce(old.online_link, '')) then
    perform private.notify_participants(
      new.id, 'perubahan_jadwal',
      'Perubahan jadwal: ' || new.title,
      'Jadwal atau tempat rapat berubah.' || E'\n\n' || private.meeting_summary(new),
      'ubah:' || new.id || ':' || extract(epoch from clock_timestamp())::bigint
    );
  end if;
  return null;
end;
$$;

create trigger meetings_notify_change
  after update on public.meetings
  for each row execute function private.meetings_notify_change();

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.app_settings enable row level security;
alter table public.meeting_number_seq enable row level security;
alter table public.meetings enable row level security;
alter table public.meeting_units enable row level security;
alter table public.meeting_agenda_items enable row level security;
alter table public.meeting_participants enable row level security;
alter table public.invitations enable row level security;
alter table public.notifications enable row level security;
alter table public.access_permissions enable row level security;

revoke all on public.app_settings, public.meeting_number_seq, public.meetings, public.meeting_units,
              public.meeting_agenda_items, public.meeting_participants, public.invitations,
              public.notifications, public.access_permissions from anon;
revoke all on public.meeting_number_seq from authenticated;
revoke insert, delete, truncate on public.meetings from authenticated;
revoke insert, update, delete, truncate on public.invitations from authenticated;
revoke insert, update, delete, truncate on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;
revoke delete, truncate on public.access_permissions, public.app_settings from authenticated;

create policy app_settings_select on public.app_settings
  for select to authenticated using (private.is_active_user());
create policy app_settings_update on public.app_settings
  for update to authenticated using (private.is_admin()) with check (private.is_admin());
create policy app_settings_insert on public.app_settings
  for insert to authenticated with check (private.is_admin());

create policy meetings_select on public.meetings
  for select to authenticated using (private.can_view_meeting(id));
create policy meetings_update on public.meetings
  for update to authenticated
  using (private.can_manage_meeting(id) and private.meeting_editable(id))
  with check (private.can_manage_meeting(id));

create policy meeting_units_select on public.meeting_units
  for select to authenticated using (private.can_view_meeting(meeting_id));
create policy meeting_units_write on public.meeting_units
  for all to authenticated
  using (private.can_manage_meeting(meeting_id) and private.meeting_editable(meeting_id))
  with check (private.can_manage_meeting(meeting_id) and private.meeting_editable(meeting_id));

create policy agenda_select on public.meeting_agenda_items
  for select to authenticated using (private.can_view_meeting(meeting_id));
create policy agenda_write on public.meeting_agenda_items
  for all to authenticated
  using (private.can_manage_meeting(meeting_id) and private.meeting_editable(meeting_id))
  with check (private.can_manage_meeting(meeting_id) and private.meeting_editable(meeting_id));

create policy participants_select on public.meeting_participants
  for select to authenticated using (private.can_view_meeting(meeting_id));
create policy participants_write on public.meeting_participants
  for all to authenticated
  using (private.can_manage_meeting(meeting_id) and private.meeting_editable(meeting_id))
  with check (private.can_manage_meeting(meeting_id) and private.meeting_editable(meeting_id));

create policy invitations_select on public.invitations
  for select to authenticated
  using (
    private.can_manage_meeting(meeting_id)
    or exists (select 1 from public.meeting_participants mp
                where mp.id = participant_id and mp.user_id = auth.uid())
  );

create policy notifications_select on public.notifications
  for select to authenticated using (user_id = auth.uid() and channel = 'in_app');
create policy notifications_update on public.notifications
  for update to authenticated
  using (user_id = auth.uid() and channel = 'in_app')
  with check (user_id = auth.uid() and channel = 'in_app');

create policy access_permissions_select on public.access_permissions
  for select to authenticated
  using (grantee_user_id = auth.uid() or requested_by = auth.uid() or private.is_admin());
create policy access_permissions_request on public.access_permissions
  for insert to authenticated
  with check (
    status = 'diminta' and requested_by = auth.uid() and grantee_user_id = auth.uid()
    and decided_by is null and private.is_active_user()
  );
create policy access_permissions_decide on public.access_permissions
  for update to authenticated using (private.is_admin()) with check (private.is_admin());

-- ---------------------------------------------------------------------
-- RPC
-- ---------------------------------------------------------------------
-- Simpan agenda, unit bersama, dan peserta dari payload JSON (dipakai saat buat dan ubah).
create or replace function private.save_meeting_children(p_meeting uuid, p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_seq int := 0;
  v_organizer uuid;
  v_notulis uuid;
begin
  select m.organizer_id into v_organizer from public.meetings m where m.id = p_meeting;

  -- Agenda: diganti seluruhnya.
  delete from public.meeting_agenda_items where meeting_id = p_meeting;
  for v_item in select * from jsonb_array_elements(coalesce(p -> 'agenda', '[]'::jsonb)) loop
    if length(btrim(coalesce(v_item ->> 'title', ''))) = 0 then
      continue;
    end if;
    v_seq := v_seq + 1;
    insert into public.meeting_agenda_items (meeting_id, seq, title, presenter, duration_min)
    values (p_meeting, v_seq, btrim(v_item ->> 'title'),
            nullif(btrim(coalesce(v_item ->> 'presenter', '')), ''),
            nullif(v_item ->> 'duration_min', '')::int);
  end loop;
  if v_seq = 0 then
    raise exception 'Minimal satu butir agenda wajib diisi' using errcode = 'check_violation';
  end if;

  -- Unit penyelenggara bersama.
  delete from public.meeting_units where meeting_id = p_meeting;
  insert into public.meeting_units (meeting_id, unit_id)
  select distinct p_meeting, (u #>> '{}')::uuid
    from jsonb_array_elements(coalesce(p -> 'co_unit_ids', '[]'::jsonb)) u
   where (u #>> '{}')::uuid <> (select m.unit_id from public.meetings m where m.id = p_meeting);

  -- Peserta: hapus yang tidak ada lagi di payload, lalu sisipkan/perbarui.
  delete from public.meeting_participants mp
   where mp.meeting_id = p_meeting
     and mp.user_id is not null
     and mp.user_id <> v_organizer
     and mp.user_id not in (
       select (x ->> 'user_id')::uuid from jsonb_array_elements(coalesce(p -> 'participants', '[]'::jsonb)) x
        where x ->> 'user_id' is not null
     );
  delete from public.meeting_participants mp
   where mp.meeting_id = p_meeting
     and mp.user_id is null
     and mp.id not in (
       select (x ->> 'id')::uuid from jsonb_array_elements(coalesce(p -> 'participants', '[]'::jsonb)) x
        where x ->> 'id' is not null and x ->> 'user_id' is null
     );

  -- Pembuat rapat selalu tercatat sebagai penyelenggara.
  insert into public.meeting_participants (meeting_id, user_id, role)
  values (p_meeting, v_organizer, 'penyelenggara')
  on conflict (meeting_id, user_id) where user_id is not null do update set role = 'penyelenggara';

  for v_item in select * from jsonb_array_elements(coalesce(p -> 'participants', '[]'::jsonb)) loop
    if v_item ->> 'user_id' is not null then
      if (v_item ->> 'user_id')::uuid = v_organizer then
        continue;
      end if;
      if not exists (select 1 from public.profiles pr where pr.id = (v_item ->> 'user_id')::uuid and pr.is_active) then
        raise exception 'Peserta internal tidak ditemukan atau nonaktif' using errcode = 'foreign_key_violation';
      end if;
      insert into public.meeting_participants (meeting_id, user_id, role)
      values (p_meeting, (v_item ->> 'user_id')::uuid,
              coalesce(nullif(v_item ->> 'role', ''), 'peserta')::public.participant_role)
      on conflict (meeting_id, user_id) where user_id is not null
      do update set role = excluded.role;
    elsif v_item ->> 'id' is not null then
      update public.meeting_participants
         set ext_name = btrim(v_item ->> 'ext_name'),
             ext_org = nullif(btrim(coalesce(v_item ->> 'ext_org', '')), ''),
             ext_position = nullif(btrim(coalesce(v_item ->> 'ext_position', '')), ''),
             ext_email = nullif(lower(btrim(coalesce(v_item ->> 'ext_email', ''))), ''),
             ext_phone = nullif(btrim(coalesce(v_item ->> 'ext_phone', '')), ''),
             role = coalesce(nullif(v_item ->> 'role', ''), 'peserta')::public.participant_role
       where id = (v_item ->> 'id')::uuid and meeting_id = p_meeting;
    else
      insert into public.meeting_participants (meeting_id, ext_name, ext_org, ext_position, ext_email, ext_phone, role)
      values (p_meeting, btrim(v_item ->> 'ext_name'),
              nullif(btrim(coalesce(v_item ->> 'ext_org', '')), ''),
              nullif(btrim(coalesce(v_item ->> 'ext_position', '')), ''),
              nullif(lower(btrim(coalesce(v_item ->> 'ext_email', ''))), ''),
              nullif(btrim(coalesce(v_item ->> 'ext_phone', '')), ''),
              coalesce(nullif(v_item ->> 'role', ''), 'peserta')::public.participant_role);
    end if;
  end loop;

  -- Notulis rapat mengikuti peserta berperan notulis (paling banyak satu).
  if (select count(*) from public.meeting_participants
       where meeting_id = p_meeting and role = 'notulis') > 1 then
    raise exception 'Notulis rapat hanya satu orang' using errcode = 'check_violation';
  end if;
  select mp.user_id into v_notulis from public.meeting_participants mp
   where mp.meeting_id = p_meeting and mp.role = 'notulis';
  update public.meetings set notulis_id = v_notulis where id = p_meeting and notulis_id is distinct from v_notulis;
end;
$$;

create or replace function private.validate_meeting_payload(p jsonb)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if length(btrim(coalesce(p ->> 'title', ''))) = 0 then
    raise exception 'Judul rapat wajib diisi' using errcode = 'check_violation';
  end if;
  if length(btrim(coalesce(p ->> 'location', ''))) = 0 then
    raise exception 'Lokasi rapat wajib diisi' using errcode = 'check_violation';
  end if;
  if (p ->> 'start_at') is null or (p ->> 'end_at') is null
     or (p ->> 'end_at')::timestamptz <= (p ->> 'start_at')::timestamptz then
    raise exception 'Waktu selesai harus setelah waktu mulai' using errcode = 'check_violation';
  end if;
end;
$$;

create or replace function public.create_meeting(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_unit uuid := (p ->> 'unit_id')::uuid;
  v_id uuid;
begin
  if not private.is_active_user() then
    raise exception 'Akun tidak aktif' using errcode = 'insufficient_privilege';
  end if;
  if v_unit is null or not exists (select 1 from public.units u where u.id = v_unit and u.is_active) then
    raise exception 'Unit penyelenggara tidak valid' using errcode = 'foreign_key_violation';
  end if;
  if not (private.is_admin() or private.has_role_in_unit('penyelenggara', v_unit)) then
    raise exception 'Anda bukan Penyelenggara pada unit ini' using errcode = 'insufficient_privilege';
  end if;
  perform private.validate_meeting_payload(p);

  insert into public.meetings (number, title, type, security_class, unit_id, organizer_id,
                               start_at, end_at, location, online_link, description)
  values (
    private.next_meeting_number(v_unit, (p ->> 'start_at')::timestamptz),
    btrim(p ->> 'title'),
    (p ->> 'type')::public.meeting_type,
    coalesce(nullif(p ->> 'security_class', ''), 'terbuka')::public.security_class,
    v_unit,
    auth.uid(),
    (p ->> 'start_at')::timestamptz,
    (p ->> 'end_at')::timestamptz,
    btrim(p ->> 'location'),
    nullif(btrim(coalesce(p ->> 'online_link', '')), ''),
    nullif(btrim(coalesce(p ->> 'description', '')), '')
  )
  returning id into v_id;

  perform private.save_meeting_children(v_id, p);
  return v_id;
end;
$$;

create or replace function public.update_meeting(p_id uuid, p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.can_manage_meeting(p_id) then
    raise exception 'Anda tidak berwenang mengubah rapat ini' using errcode = 'insufficient_privilege';
  end if;
  if not private.meeting_editable(p_id) then
    raise exception 'Rapat yang sudah berlangsung tidak dapat diubah' using errcode = 'check_violation';
  end if;
  perform private.validate_meeting_payload(p);

  update public.meetings
     set title = btrim(p ->> 'title'),
         type = (p ->> 'type')::public.meeting_type,
         security_class = coalesce(nullif(p ->> 'security_class', ''), 'terbuka')::public.security_class,
         start_at = (p ->> 'start_at')::timestamptz,
         end_at = (p ->> 'end_at')::timestamptz,
         location = btrim(p ->> 'location'),
         online_link = nullif(btrim(coalesce(p ->> 'online_link', '')), ''),
         description = nullif(btrim(coalesce(p ->> 'description', '')), '')
   where id = p_id;

  perform private.save_meeting_children(p_id, p);
end;
$$;

-- Kirim (atau kirim ulang) undangan ke seluruh peserta dan jadwalkan rapat.
create or replace function public.send_invitations(p_id uuid, p_resend boolean default false)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.meetings;
  v_round int;
  v_count int;
begin
  if not private.can_manage_meeting(p_id) then
    raise exception 'Anda tidak berwenang mengirim undangan rapat ini' using errcode = 'insufficient_privilege';
  end if;
  select * into m from public.meetings where id = p_id;
  if m.status not in ('draf', 'terjadwal') then
    raise exception 'Undangan hanya dapat dikirim untuk rapat berstatus draf atau terjadwal'
      using errcode = 'check_violation';
  end if;
  if m.start_at < now() then
    raise exception 'Waktu rapat sudah lewat; ubah jadwal terlebih dahulu' using errcode = 'check_violation';
  end if;

  -- Undangan baru untuk peserta yang belum punya; kirim ulang menambah putaran.
  insert into public.invitations (meeting_id, participant_id)
  select mp.meeting_id, mp.id from public.meeting_participants mp
   where mp.meeting_id = p_id
  on conflict (participant_id) do nothing;

  update public.invitations
     set send_count = send_count + 1,
         last_sent_at = now(),
         status = 'antre'
   where meeting_id = p_id
     and (p_resend or send_count = 0);

  select coalesce(max(send_count), 1) into v_round from public.invitations where meeting_id = p_id;

  v_count := private.notify_participants(
    p_id, 'undangan',
    'Undangan rapat: ' || m.title,
    'Anda diundang menghadiri rapat ' || m.title || '.' || E'\n\n' || private.meeting_summary(m)
      || coalesce(E'\n\n' || m.description, ''),
    'undangan:' || p_id || ':' || v_round
  );

  -- Peserta internal langsung menerima in-app; status email diperbarui oleh pengirim.
  update public.invitations i
     set status = 'terkirim'
    from public.meeting_participants mp
    left join public.profiles pr on pr.id = mp.user_id
   where i.participant_id = mp.id
     and i.meeting_id = p_id
     and i.status = 'antre'
     and mp.user_id is not null
     and coalesce(mp.ext_email, pr.email) is null;

  perform set_config('app.meeting_rpc', 'on', true);
  update public.meetings set status = 'terjadwal', status_reason = null where id = p_id and status = 'draf';
  perform set_config('app.meeting_rpc', 'off', true);

  return v_count;
end;
$$;

-- Tunda, jadwalkan ulang, atau batalkan rapat.
create or replace function public.set_meeting_status(p_id uuid, p_status public.meeting_status, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.meetings;
begin
  if not private.can_manage_meeting(p_id) then
    raise exception 'Anda tidak berwenang mengubah status rapat ini' using errcode = 'insufficient_privilege';
  end if;
  select * into m from public.meetings where id = p_id;

  if not (
    (m.status = 'terjadwal' and p_status = 'ditunda')
    or (m.status = 'ditunda' and p_status = 'terjadwal')
    or (m.status in ('draf', 'terjadwal', 'ditunda') and p_status = 'dibatalkan')
  ) then
    raise exception 'Perubahan status dari % ke % tidak diizinkan', m.status, p_status
      using errcode = 'check_violation';
  end if;
  if p_status in ('ditunda', 'dibatalkan') and length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'Alasan wajib diisi' using errcode = 'check_violation';
  end if;

  perform set_config('app.meeting_rpc', 'on', true);
  update public.meetings
     set status = p_status,
         status_reason = case when p_status in ('ditunda', 'dibatalkan') then btrim(p_reason) end
   where id = p_id;
  perform set_config('app.meeting_rpc', 'off', true);

  if m.status <> 'draf' then
    perform private.notify_participants(
      p_id,
      case p_status when 'dibatalkan' then 'pembatalan' when 'ditunda' then 'penundaan' else 'perubahan_jadwal' end,
      case p_status when 'dibatalkan' then 'Rapat dibatalkan: ' when 'ditunda' then 'Rapat ditunda: '
                    else 'Rapat dijadwalkan kembali: ' end || m.title,
      case p_status when 'terjadwal' then 'Rapat dijadwalkan kembali.'
                    else 'Alasan: ' || btrim(p_reason) end
        || E'\n\n' || private.meeting_summary(m),
      'status:' || p_id || ':' || p_status || ':' || extract(epoch from clock_timestamp())::bigint
    );
  end if;
end;
$$;

-- Tandai notifikasi in-app sudah dibaca (semua bila p_ids null).
create or replace function public.mark_notifications_read(p_ids uuid[] default null)
returns int
language sql
security invoker
set search_path = ''
as $$
  with updated as (
    update public.notifications
       set read_at = now()
     where user_id = auth.uid()
       and channel = 'in_app'
       and read_at is null
       and (p_ids is null or id = any (p_ids))
    returning 1
  )
  select count(*)::int from updated
$$;

-- Direktori pegawai aktif untuk memilih peserta.
create or replace function public.search_people(p_query text, p_limit int default 20)
returns table (id uuid, full_name text, jabatan text, unit_name text)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.id, p.full_name, p.jabatan, u.name
    from public.profiles p
    left join public.units u on u.id = p.unit_id
   where p.is_active
     and (p.full_name ilike '%' || p_query || '%' or p.nip ilike p_query || '%' or u.name ilike '%' || p_query || '%')
   order by p.full_name
   limit least(greatest(p_limit, 1), 50)
$$;

-- Unit tempat pengguna boleh membuat rapat.
create or replace function public.my_organizer_units()
returns table (id uuid, code text, name text)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, u.code, u.name
    from public.units u
   where u.is_active
     and (private.is_admin() or private.has_role_in_unit('penyelenggara', u.id))
   order by u.name
$$;

-- Pengirim email (Edge Function, service role): ambil antrean dan laporkan hasil.
create or replace function public.claim_email_notifications(p_limit int default 50)
returns setof public.notifications
language sql
security definer
set search_path = ''
as $$
  update public.notifications n
     set status = 'mengirim', attempts = n.attempts + 1
   where n.id in (
     select q.id from public.notifications q
      where q.channel = 'email'
        and q.status in ('antre', 'gagal')
        and q.attempts < 5
        and q.scheduled_at <= now()
      order by q.scheduled_at
      limit least(greatest(p_limit, 1), 200)
      for update skip locked
   )
  returning n.*
$$;

create or replace function public.complete_email_notification(p_id uuid, p_ok boolean, p_error text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invitation uuid;
begin
  update public.notifications
     set status = case when p_ok then 'terkirim' else 'gagal' end,
         sent_at = case when p_ok then now() end,
         last_error = case when p_ok then null else left(p_error, 500) end,
         scheduled_at = case when p_ok then scheduled_at else now() + make_interval(mins => 5 * attempts) end
   where id = p_id
  returning invitation_id into v_invitation;

  if v_invitation is not null then
    update public.invitations
       set status = case when p_ok then 'terkirim' else 'gagal' end,
           last_error = case when p_ok then null else left(p_error, 500) end
     where id = v_invitation and status <> 'dibaca';
  end if;
end;
$$;

-- Pengingat H-1 (dijalankan pg_cron tiap pagi).
create or replace function private.enqueue_meeting_reminders()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.meetings;
  v_total int := 0;
begin
  for m in
    select * from public.meetings
     where status = 'terjadwal' and deleted_at is null
       and (start_at at time zone 'Asia/Jakarta')::date = (now() at time zone 'Asia/Jakarta')::date + 1
  loop
    v_total := v_total + private.notify_participants(
      m.id, 'pengingat_rapat',
      'Pengingat rapat besok: ' || m.title,
      'Rapat berikut dijadwalkan besok.' || E'\n\n' || private.meeting_summary(m),
      'pengingat:' || m.id || ':' || (m.start_at at time zone 'Asia/Jakarta')::date
    );
  end loop;
  return v_total;
end;
$$;

revoke execute on function public.claim_email_notifications(int) from public, anon, authenticated;
revoke execute on function public.complete_email_notification(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.claim_email_notifications(int) to service_role;
grant execute on function public.complete_email_notification(uuid, boolean, text) to service_role;

revoke execute on function public.create_meeting(jsonb) from public, anon;
revoke execute on function public.update_meeting(uuid, jsonb) from public, anon;
revoke execute on function public.send_invitations(uuid, boolean) from public, anon;
revoke execute on function public.set_meeting_status(uuid, public.meeting_status, text) from public, anon;
revoke execute on function public.mark_notifications_read(uuid[]) from public, anon;
revoke execute on function public.search_people(text, int) from public, anon;
revoke execute on function public.my_organizer_units() from public, anon;
grant execute on function public.create_meeting(jsonb) to authenticated;
grant execute on function public.update_meeting(uuid, jsonb) to authenticated;
grant execute on function public.send_invitations(uuid, boolean) to authenticated;
grant execute on function public.set_meeting_status(uuid, public.meeting_status, text) to authenticated;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;
grant execute on function public.search_people(text, int) to authenticated;
grant execute on function public.my_organizer_units() to authenticated;

-- Untuk UI: apakah pengguna boleh mengelola rapat ini (tombol ubah/kirim undangan).
create or replace function public.can_manage_meeting(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.can_manage_meeting(p_id)
$$;

revoke execute on function public.can_manage_meeting(uuid) from public, anon;
grant execute on function public.can_manage_meeting(uuid) to authenticated;

revoke execute on all functions in schema private from anon;

-- Jadwal pengingat harian 07.00 WIB bila pg_cron tersedia (Supabase hosted).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('pengingat-rapat-harian', '0 0 * * *', 'select private.enqueue_meeting_reminders()');
  end if;
end;
$$;
