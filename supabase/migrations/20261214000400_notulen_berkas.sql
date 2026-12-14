-- =====================================================================
-- Modul 4: Notulen, lampiran, foto
--   * notulen per rapat dengan template per agenda, simpan otomatis, versi,
--   * berkas (materi, lampiran, foto) di Storage privat, hanya lewat signed URL
--     yang diterbitkan Edge Function setelah cek izin + dicatat audit,
--   * foto wajib kecuali dikecualikan Admin Pusat dengan alasan,
--   * kelengkapan dokumentasi rapat.
-- =====================================================================

create type public.doc_status as enum ('draf', 'diajukan', 'revisi', 'disahkan', 'dibatalkan');
create type public.file_kind as enum (
  'undangan', 'daftar_hadir', 'notulen_final', 'berita_acara', 'materi', 'lampiran',
  'daftar_tindak_lanjut', 'ekspor', 'foto'
);

alter table public.notifications drop constraint notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type in (
  'undangan', 'perubahan_jadwal', 'pembatalan', 'penundaan', 'pengingat_rapat', 'link_absensi',
  'pengesahan_notulen', 'pengecualian_foto',
  'notulen_belum_final', 'tindak_lanjut_jatuh_tempo', 'tindak_lanjut_overdue', 'umum'
));

-- ---------------------------------------------------------------------
-- Hak baca notulen
--   Admin Pusat, inti rapat, anggota unit INDUK penyelenggara (termasuk rahasia),
--   notulen terbuka: anggota unit penyelenggara/unit bersama dan peserta dari unit mana pun,
--   atau pemegang izin lihat_notulen.
-- ---------------------------------------------------------------------
create or replace function private.is_parent_of_unit(p_unit uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.units u
     where u.id = p_unit
       and private.current_unit_id() is not null
       and private.current_unit_id() <> u.id
       and private.current_unit_id() = any (u.path)
  )
$$;

create or replace function private.can_view_minutes(p_meeting uuid)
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
         or private.is_parent_of_unit(m.unit_id)
         or exists (select 1 from public.meeting_units mu
                     where mu.meeting_id = m.id and private.is_parent_of_unit(mu.unit_id))
         or (m.security_class = 'terbuka' and (
               private.unit_in_scope(m.unit_id)
               or private.is_participant(m.id)
               or exists (select 1 from public.meeting_units mu
                           where mu.meeting_id = m.id and private.unit_in_scope(mu.unit_id))))
         or private.has_grant(m.id, 'lihat_notulen')
       )
  )
$$;

-- Notulis rapat atau pengelola rapat.
create or replace function private.can_write_minutes(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_active_user() and exists (
    select 1 from public.meetings m
     where m.id = p_meeting
       and m.deleted_at is null
       and (m.notulis_id = auth.uid() or private.can_manage_meeting(m.id))
  )
$$;

-- ---------------------------------------------------------------------
-- Notulen
-- ---------------------------------------------------------------------
create table public.minutes (
  id                uuid primary key default gen_random_uuid(),
  meeting_id        uuid not null unique references public.meetings (id) on delete cascade,
  version           int not null default 0,
  status            public.doc_status not null default 'draf',
  template_version  int not null default 1,
  content           jsonb not null default '{}'::jsonb,
  content_hash      text,
  return_note       text,
  updated_by        uuid references public.profiles (id) on delete restrict,
  submitted_at      timestamptz,
  submitted_by      uuid references public.profiles (id) on delete restrict,
  finalized_at      timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint minutes_content_object check (jsonb_typeof(content) = 'object'),
  constraint minutes_content_size check (octet_length(content::text) <= 500000)
);

create trigger minutes_set_updated_at
  before update on public.minutes
  for each row execute function private.set_updated_at();

-- Notulen yang sudah disahkan dibekukan.
create or replace function private.minutes_freeze()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'disahkan' then
    raise exception 'Notulen yang sudah disahkan tidak dapat diubah' using errcode = 'insufficient_privilege';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger minutes_freeze
  before update or delete on public.minutes
  for each row execute function private.minutes_freeze();

-- Snapshot setiap pengajuan; tidak dapat diubah atau dihapus.
create table public.minutes_versions (
  id            uuid primary key default gen_random_uuid(),
  minutes_id    uuid not null references public.minutes (id) on delete restrict,
  meeting_id    uuid not null references public.meetings (id) on delete restrict,
  version       int not null,
  content       jsonb not null,
  content_hash  text not null,
  changed_by    uuid references public.profiles (id) on delete restrict,
  change_note   text,
  created_at    timestamptz not null default now(),
  constraint minutes_versions_unique unique (minutes_id, version)
);

create or replace function private.tg_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Riwayat versi tidak dapat diubah atau dihapus' using errcode = 'insufficient_privilege';
end;
$$;

create trigger minutes_versions_immutable
  before update or delete on public.minutes_versions
  for each row execute function private.tg_immutable();

create trigger minutes_versions_audit
  after insert on public.minutes_versions
  for each row execute function audit.tg_row_change();

-- ---------------------------------------------------------------------
-- Berkas (materi, lampiran, foto, dan dokumen sistem di modul berikutnya)
-- ---------------------------------------------------------------------
create table public.attachments (
  id            uuid primary key default gen_random_uuid(),
  meeting_id    uuid not null references public.meetings (id) on delete restrict,
  kind          public.file_kind not null,
  storage_path  text not null unique,
  file_name     text not null,
  mime          text not null,
  size_bytes    bigint not null,
  sha256        text,
  caption       text,
  status        text not null default 'menunggu',
  uploaded_by   uuid references public.profiles (id) on delete restrict,
  created_at    timestamptz not null default now(),
  completed_at  timestamptz,
  deleted_at    timestamptz,
  deleted_by    uuid references public.profiles (id) on delete restrict,
  constraint attachments_status check (status in ('menunggu', 'aktif')),
  constraint attachments_active_hash check (status = 'menunggu' or sha256 ~ '^[0-9a-f]{64}$'),
  constraint attachments_file_name check (length(btrim(file_name)) between 1 and 200),
  constraint attachments_caption check (caption is null or length(caption) <= 300),
  constraint attachments_mime check (mime in (
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'image/jpeg', 'image/png', 'image/webp'
  )),
  constraint attachments_photo_mime check (kind <> 'foto' or mime in ('image/jpeg', 'image/png', 'image/webp')),
  constraint attachments_size check (size_bytes > 0 and size_bytes <= 20971520)
);

create index attachments_meeting_kind_idx on public.attachments (meeting_id, kind);

create trigger attachments_audit
  after insert or update or delete on public.attachments
  for each row execute function audit.tg_row_change();

create or replace function private.can_view_attachment(p_meeting uuid, p_kind public.file_kind)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_kind = 'materi' then private.can_view_meeting(p_meeting)
              else private.can_view_minutes(p_meeting) end
$$;

-- Bucket privat. Tanpa policy storage untuk peran klien: hanya service role (Edge Function).
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage')
     and exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                  where n.nspname = 'storage' and c.relname = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('dokumen-rapat', 'dokumen-rapat', false, 20971520, array[
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'image/jpeg', 'image/png', 'image/webp'
    ])
    on conflict (id) do nothing;
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.minutes enable row level security;
alter table public.minutes_versions enable row level security;
alter table public.attachments enable row level security;

revoke all on public.minutes, public.minutes_versions, public.attachments from anon;
revoke insert, update, delete, truncate on public.minutes, public.minutes_versions, public.attachments
  from authenticated;

create policy minutes_select on public.minutes
  for select to authenticated using (private.can_view_minutes(meeting_id));
create policy minutes_versions_select on public.minutes_versions
  for select to authenticated using (private.can_view_minutes(meeting_id));
create policy attachments_select on public.attachments
  for select to authenticated
  using (
    private.can_view_attachment(meeting_id, kind)
    and ((status = 'aktif' and deleted_at is null) or private.is_admin())
  );

-- ---------------------------------------------------------------------
-- Helper notulen
-- ---------------------------------------------------------------------

-- Template kosong dari agenda rapat.
create or replace function private.minutes_template(p_meeting uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'pembukaan', '',
    'agenda', coalesce((
      select jsonb_agg(jsonb_build_object(
               'agenda_item_id', a.id, 'title', a.title, 'pembahasan', '', 'keputusan', '')
             order by a.seq)
        from public.meeting_agenda_items a where a.meeting_id = p_meeting), '[]'::jsonb),
    'lain_lain', '',
    'penutup', ''
  )
$$;

-- Normalisasi isi dari klien: hanya kunci yang dikenal, agenda mengikuti agenda rapat.
create or replace function private.normalize_minutes(p_meeting uuid, p jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'pembukaan', left(coalesce(p ->> 'pembukaan', ''), 20000),
    'agenda', coalesce((
      select jsonb_agg(jsonb_build_object(
               'agenda_item_id', a.id,
               'title', a.title,
               'pembahasan', left(coalesce(src ->> 'pembahasan', ''), 50000),
               'keputusan', left(coalesce(src ->> 'keputusan', ''), 20000))
             order by a.seq)
        from public.meeting_agenda_items a
        left join lateral (
          select e from jsonb_array_elements(coalesce(p -> 'agenda', '[]'::jsonb)) e
           where e ->> 'agenda_item_id' = a.id::text
           limit 1
        ) s(src) on true
       where a.meeting_id = p_meeting), '[]'::jsonb),
    'lain_lain', left(coalesce(p ->> 'lain_lain', ''), 20000),
    'penutup', left(coalesce(p ->> 'penutup', ''), 20000)
  )
$$;

create or replace function private.content_hash(p jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(p::text, 'UTF8')), 'hex')
$$;

-- Daftar kekurangan sebelum notulen dapat diajukan.
create or replace function private.minutes_missing(p_meeting uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  m public.meetings;
  mi public.minutes;
  v_missing text[] := '{}';
begin
  select * into m from public.meetings where id = p_meeting;
  select * into mi from public.minutes where meeting_id = p_meeting;
  if m.attendance_closed_at is null then
    v_missing := array_append(v_missing, 'Absensi belum ditutup');
  end if;
  if m.chair_id is null then
    v_missing := array_append(v_missing, 'Pimpinan Rapat belum ditetapkan');
  end if;
  if mi.id is null or length(btrim(coalesce(mi.content ->> 'pembukaan', ''))) = 0 then
    v_missing := array_append(v_missing, 'Pembukaan belum diisi');
  end if;
  if mi.id is null or exists (
       select 1 from jsonb_array_elements(coalesce(mi.content -> 'agenda', '[]'::jsonb)) e
        where length(btrim(coalesce(e ->> 'pembahasan', ''))) = 0)
     or jsonb_array_length(coalesce(mi.content -> 'agenda', '[]'::jsonb))
        <> (select count(*) from public.meeting_agenda_items where meeting_id = p_meeting) then
    v_missing := array_append(v_missing, 'Pembahasan setiap agenda belum lengkap');
  end if;
  if not m.photo_exempt and not exists (
       select 1 from public.attachments
        where meeting_id = p_meeting and kind = 'foto' and status = 'aktif' and deleted_at is null) then
    v_missing := array_append(v_missing, 'Minimal satu foto kegiatan (atau pengecualian dari Admin Pusat)');
  end if;
  return v_missing;
end;
$$;

grant execute on all functions in schema private to authenticated, service_role;
revoke execute on all functions in schema private from anon;

-- ---------------------------------------------------------------------
-- RPC notulen
-- ---------------------------------------------------------------------
create or replace function public.minutes_state(p_meeting uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  m public.meetings;
  mi public.minutes;
  v_write boolean;
begin
  if not private.can_view_meeting(p_meeting) then
    return null;
  end if;
  select * into m from public.meetings where id = p_meeting;
  select * into mi from public.minutes where meeting_id = p_meeting;
  v_write := private.can_write_minutes(p_meeting);
  return jsonb_build_object(
    'can_view', private.can_view_minutes(p_meeting),
    'can_write', v_write,
    'editable', v_write
                and m.status in ('berlangsung', 'notulensi')
                and coalesce(mi.status, 'draf') in ('draf', 'revisi'),
    'can_upload', v_write and m.status in ('terjadwal', 'berlangsung', 'notulensi')
                  and coalesce(mi.status, 'draf') in ('draf', 'revisi'),
    'meeting_status', m.status,
    'status', coalesce(mi.status::text, 'draf'),
    'version', coalesce(mi.version, 0),
    'updated_at', mi.updated_at,
    'return_note', mi.return_note,
    'photo_exempt', m.photo_exempt,
    'photo_exempt_reason', m.photo_exempt_reason,
    'missing', to_jsonb(private.minutes_missing(p_meeting)),
    'is_admin', private.is_admin()
  );
end;
$$;

-- Ambil isi notulen (atau template kosong) untuk editor.
create or replace function public.get_minutes(p_meeting uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  mi public.minutes;
begin
  if not private.can_view_minutes(p_meeting) then
    raise exception 'Anda tidak berhak membaca notulen rapat ini' using errcode = 'insufficient_privilege';
  end if;
  select * into mi from public.minutes where meeting_id = p_meeting;
  return jsonb_build_object(
    'content', coalesce(private.normalize_minutes(p_meeting, mi.content), private.minutes_template(p_meeting)),
    'updated_at', mi.updated_at
  );
end;
$$;

-- Simpan (otomatis) isi notulen. p_base: updated_at yang dimiliki editor, untuk mencegah
-- menimpa perubahan orang lain.
create or replace function public.save_minutes(p_meeting uuid, p_content jsonb, p_base timestamptz default null)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.meetings;
  mi public.minutes;
  v_content jsonb;
  v_hash text;
begin
  if not private.can_write_minutes(p_meeting) then
    raise exception 'Hanya notulis atau penyelenggara yang dapat menulis notulen' using errcode = 'insufficient_privilege';
  end if;
  select * into m from public.meetings where id = p_meeting;
  if m.status not in ('berlangsung', 'notulensi') then
    raise exception 'Notulen hanya dapat ditulis saat rapat berlangsung atau tahap notulensi'
      using errcode = 'check_violation';
  end if;
  if p_content is null or jsonb_typeof(p_content) <> 'object' then
    raise exception 'Isi notulen tidak valid' using errcode = 'check_violation';
  end if;

  select * into mi from public.minutes where meeting_id = p_meeting for update;
  if mi.id is not null and mi.status not in ('draf', 'revisi') then
    raise exception 'Notulen sedang diajukan atau sudah disahkan' using errcode = 'check_violation';
  end if;
  if mi.id is not null and p_base is not null and date_trunc('milliseconds', mi.updated_at) <> date_trunc('milliseconds', p_base) then
    raise exception 'Notulen telah diubah oleh pengguna lain. Muat ulang halaman sebelum melanjutkan.'
      using errcode = 'P0001', hint = 'KONFLIK';
  end if;

  v_content := private.normalize_minutes(p_meeting, p_content);
  v_hash := private.content_hash(v_content);

  if mi.id is null then
    insert into public.minutes (meeting_id, content, content_hash, updated_by)
    values (p_meeting, v_content, v_hash, auth.uid())
    returning * into mi;
  elsif mi.content_hash is distinct from v_hash then
    update public.minutes
       set content = v_content, content_hash = v_hash, updated_by = auth.uid()
     where id = mi.id
    returning * into mi;
  else
    return mi.updated_at;
  end if;

  -- Jejak audit ringkas (hash, bukan isi penuh) agar simpan otomatis tidak membanjiri log.
  perform audit.write('update', 'minutes', mi.id::text, p_meeting, null,
                      jsonb_build_object('content_hash', v_hash, 'status', mi.status, 'bytes', octet_length(v_content::text)));
  return mi.updated_at;
end;
$$;

-- Ajukan notulen ke Pimpinan Rapat.
create or replace function public.submit_minutes(p_meeting uuid, p_note text default null)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.meetings;
  mi public.minutes;
  v_missing text[];
begin
  if not private.can_write_minutes(p_meeting) then
    raise exception 'Hanya notulis atau penyelenggara yang dapat mengajukan notulen' using errcode = 'insufficient_privilege';
  end if;
  select * into m from public.meetings where id = p_meeting for update;
  select * into mi from public.minutes where meeting_id = p_meeting for update;
  if m.status <> 'notulensi' or mi.id is null or mi.status not in ('draf', 'revisi') then
    raise exception 'Notulen tidak dalam tahap yang dapat diajukan' using errcode = 'check_violation';
  end if;
  v_missing := private.minutes_missing(p_meeting);
  if cardinality(v_missing) > 0 then
    raise exception 'Belum lengkap: %', array_to_string(v_missing, '; ') using errcode = 'check_violation';
  end if;

  update public.minutes
     set version = version + 1,
         status = 'diajukan',
         submitted_at = now(),
         submitted_by = auth.uid(),
         return_note = null
   where id = mi.id
  returning * into mi;

  insert into public.minutes_versions (minutes_id, meeting_id, version, content, content_hash, changed_by, change_note)
  values (mi.id, p_meeting, mi.version, mi.content, mi.content_hash, auth.uid(),
          nullif(btrim(coalesce(p_note, '')), ''));

  perform set_config('app.meeting_rpc', 'on', true);
  update public.meetings set status = 'menunggu_pengesahan' where id = p_meeting;
  perform set_config('app.meeting_rpc', 'off', true);

  insert into public.notifications (user_id, channel, type, meeting_id, title, body, link, status, sent_at, dedupe_key)
  values (m.chair_id, 'in_app', 'pengesahan_notulen', p_meeting,
          'Notulen menunggu pengesahan: ' || m.title,
          'Notulen versi ' || mi.version || ' diajukan untuk Anda sahkan.',
          '/rapat/' || p_meeting || '/notulen', 'terkirim', now(),
          'pengesahan:' || mi.id || ':' || mi.version || ':app');
  insert into public.notifications (user_id, email, channel, type, meeting_id, title, body, link, dedupe_key)
  select p.id, p.email, 'email', 'pengesahan_notulen', p_meeting,
         'Notulen menunggu pengesahan: ' || m.title,
         'Notulen versi ' || mi.version || ' rapat berikut diajukan untuk Anda sahkan.' || E'\n\n'
           || private.meeting_summary(m),
         '/rapat/' || p_meeting || '/notulen',
         'pengesahan:' || mi.id || ':' || mi.version || ':mail'
    from public.profiles p where p.id = m.chair_id and p.is_active;

  return mi.version;
end;
$$;

-- Tarik kembali pengajuan (sebelum diputuskan pimpinan) untuk diperbaiki.
create or replace function public.withdraw_minutes(p_meeting uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  mi public.minutes;
begin
  if not private.can_write_minutes(p_meeting) then
    raise exception 'Anda tidak berwenang' using errcode = 'insufficient_privilege';
  end if;
  select * into mi from public.minutes where meeting_id = p_meeting for update;
  if mi.status is distinct from 'diajukan' then
    raise exception 'Hanya notulen yang sedang diajukan yang dapat ditarik' using errcode = 'check_violation';
  end if;
  update public.minutes set status = 'revisi' where id = mi.id;
  perform audit.write('update', 'minutes', mi.id::text, p_meeting,
                      jsonb_build_object('status', 'diajukan'), jsonb_build_object('status', 'revisi', 'tarik', true));
  perform set_config('app.meeting_rpc', 'on', true);
  update public.meetings set status = 'notulensi' where id = p_meeting and status = 'menunggu_pengesahan';
  perform set_config('app.meeting_rpc', 'off', true);
end;
$$;

-- ---------------------------------------------------------------------
-- RPC berkas (dipanggil Edge Function "files")
-- ---------------------------------------------------------------------

-- Pengguna menyiapkan unggahan; mengembalikan id + path. Objek diunggah lewat signed upload URL.
create or replace function public.prepare_upload(
  p_meeting   uuid,
  p_kind      public.file_kind,
  p_file_name text,
  p_mime      text,
  p_size      bigint,
  p_caption   text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.meetings;
  v_min_status public.doc_status;
  v_id uuid := gen_random_uuid();
  v_path text;
begin
  select * into m from public.meetings where id = p_meeting and deleted_at is null;
  if m.id is null then
    raise exception 'Rapat tidak ditemukan' using errcode = 'insufficient_privilege';
  end if;
  select status into v_min_status from public.minutes where meeting_id = p_meeting;

  if p_kind = 'materi' then
    if not private.can_manage_meeting(p_meeting) then
      raise exception 'Hanya penyelenggara yang dapat mengunggah materi' using errcode = 'insufficient_privilege';
    end if;
    if m.status not in ('draf', 'terjadwal', 'berlangsung', 'notulensi') then
      raise exception 'Materi tidak dapat ditambahkan pada tahap ini' using errcode = 'check_violation';
    end if;
  elsif p_kind in ('lampiran', 'foto') then
    if not private.can_write_minutes(p_meeting) then
      raise exception 'Hanya notulis atau penyelenggara yang dapat mengunggah lampiran/foto'
        using errcode = 'insufficient_privilege';
    end if;
    if m.status not in ('terjadwal', 'berlangsung', 'notulensi')
       or coalesce(v_min_status, 'draf') not in ('draf', 'revisi') then
      raise exception 'Lampiran dan foto hanya dapat ditambahkan sebelum notulen diajukan'
        using errcode = 'check_violation';
    end if;
  else
    raise exception 'Jenis berkas ini dibuat oleh sistem' using errcode = 'insufficient_privilege';
  end if;

  if p_size is null or p_size <= 0 or p_size > (case when p_kind = 'foto' then 10485760 else 20971520 end) then
    raise exception 'Ukuran berkas melebihi batas (foto 10 MB, dokumen 20 MB)' using errcode = 'check_violation';
  end if;

  -- Bersihkan unggahan menggantung milik pengguna ini (lebih dari 1 jam).
  delete from public.attachments
   where uploaded_by = auth.uid() and status = 'menunggu' and created_at < now() - interval '1 hour';

  v_path := p_meeting || '/' || p_kind || '/' || v_id;
  insert into public.attachments (id, meeting_id, kind, storage_path, file_name, mime, size_bytes, caption, uploaded_by)
  values (v_id, p_meeting, p_kind, v_path, btrim(p_file_name), p_mime, p_size,
          nullif(btrim(coalesce(p_caption, '')), ''), auth.uid());
  return jsonb_build_object('id', v_id, 'path', v_path);
end;
$$;

-- Service role: tandai unggahan selesai setelah Edge Function memverifikasi isi berkas.
create or replace function public.complete_upload(p_id uuid, p_user uuid, p_sha256 text, p_size bigint, p_mime text)
returns public.attachments
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.attachments;
begin
  select * into a from public.attachments where id = p_id for update;
  if a.id is null or a.status <> 'menunggu' or a.uploaded_by is distinct from p_user then
    raise exception 'Unggahan tidak ditemukan' using errcode = 'P0001';
  end if;
  if p_mime is distinct from a.mime then
    raise exception 'Isi berkas tidak sesuai jenisnya' using errcode = 'check_violation';
  end if;
  if p_size > (case when a.kind = 'foto' then 10485760 else 20971520 end) then
    raise exception 'Ukuran berkas melebihi batas' using errcode = 'check_violation';
  end if;
  update public.attachments
     set status = 'aktif', sha256 = p_sha256, size_bytes = p_size, completed_at = now()
   where id = p_id
  returning * into a;
  return a;
end;
$$;

-- Izinkan pembukaan/unduhan satu berkas; mencatat audit. Mengembalikan path untuk signed URL.
create or replace function public.authorize_file(p_id uuid, p_mode text default 'download')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.attachments;
begin
  if p_mode not in ('view', 'download') then
    raise exception 'Mode tidak dikenal' using errcode = 'check_violation';
  end if;
  select * into a from public.attachments where id = p_id;
  if a.id is null or a.status <> 'aktif'
     or (a.deleted_at is not null and not private.is_admin())
     or not private.is_active_user()
     or not private.can_view_attachment(a.meeting_id, a.kind) then
    raise exception 'Berkas tidak ditemukan atau Anda tidak berhak membukanya' using errcode = 'insufficient_privilege';
  end if;
  perform audit.write(p_mode, 'attachments', a.id::text, a.meeting_id, null,
                      jsonb_build_object('kind', a.kind, 'file_name', a.file_name, 'sha256', a.sha256));
  return jsonb_build_object('path', a.storage_path, 'file_name', a.file_name, 'mime', a.mime);
end;
$$;

-- Hapus (soft delete) berkas sebelum notulen diajukan.
create or replace function public.delete_attachment(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.attachments;
  v_min_status public.doc_status;
begin
  select * into a from public.attachments where id = p_id for update;
  if a.id is null or a.deleted_at is not null then
    raise exception 'Berkas tidak ditemukan' using errcode = 'insufficient_privilege';
  end if;
  if not (a.uploaded_by = auth.uid() and private.is_active_user()) and not private.can_manage_meeting(a.meeting_id) then
    raise exception 'Anda tidak berwenang menghapus berkas ini' using errcode = 'insufficient_privilege';
  end if;
  select status into v_min_status from public.minutes where meeting_id = a.meeting_id;
  if a.kind not in ('materi', 'lampiran', 'foto') or coalesce(v_min_status, 'draf') not in ('draf', 'revisi') then
    raise exception 'Berkas tidak dapat dihapus setelah notulen diajukan' using errcode = 'check_violation';
  end if;
  update public.attachments set deleted_at = now(), deleted_by = auth.uid() where id = p_id;
end;
$$;

-- ---------------------------------------------------------------------
-- Pengecualian foto wajib
-- ---------------------------------------------------------------------
create or replace function public.request_photo_exemption(p_meeting uuid, p_reason text)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.meetings;
  v_count int;
begin
  if not private.can_write_minutes(p_meeting) then
    raise exception 'Anda tidak berwenang' using errcode = 'insufficient_privilege';
  end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'Alasan wajib diisi' using errcode = 'check_violation';
  end if;
  select * into m from public.meetings where id = p_meeting;
  if m.photo_exempt then
    raise exception 'Rapat ini sudah mendapat pengecualian foto' using errcode = 'check_violation';
  end if;
  insert into public.notifications (user_id, channel, type, meeting_id, title, body, link, status, sent_at, dedupe_key)
  select distinct ur.user_id, 'in_app', 'pengecualian_foto', p_meeting,
         'Permintaan pengecualian foto: ' || m.title,
         'Alasan: ' || btrim(p_reason) || E'\n' || 'Diminta oleh: ' || coalesce(rp.full_name, '-'),
         '/rapat/' || p_meeting || '/berkas', 'terkirim', now(),
         'pengecualian_foto:' || p_meeting || ':' || ur.user_id
    from public.user_roles ur
    join public.profiles p on p.id = ur.user_id and p.is_active
    left join public.profiles rp on rp.id = auth.uid()
   where ur.role_code = 'admin_pusat'
     and ur.valid_from <= now() and (ur.valid_to is null or ur.valid_to > now())
  on conflict (dedupe_key) where dedupe_key is not null do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create or replace function public.grant_photo_exemption(p_meeting uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Hanya Admin Pusat (dengan MFA) yang dapat memberi pengecualian foto'
      using errcode = 'insufficient_privilege';
  end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'Alasan wajib diisi' using errcode = 'check_violation';
  end if;
  perform set_config('app.meeting_rpc', 'on', true);
  update public.meetings
     set photo_exempt = true, photo_exempt_reason = btrim(p_reason), photo_exempt_by = auth.uid()
   where id = p_meeting and deleted_at is null and status not in ('final', 'diarsipkan', 'dibatalkan');
  perform set_config('app.meeting_rpc', 'off', true);
  if not found then
    raise exception 'Rapat tidak dapat diubah' using errcode = 'check_violation';
  end if;
end;
$$;

-- Kelengkapan dokumentasi (6 butir) untuk detail rapat dan dashboard.
create or replace function public.meeting_completeness(p_meeting uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.can_view_meeting(p_meeting) then jsonb_build_object(
    'undangan', exists (select 1 from public.invitations i where i.meeting_id = m.id and i.send_count > 0),
    'absensi', m.attendance_closed_at is not null,
    'foto', m.photo_exempt or exists (select 1 from public.attachments a
                                       where a.meeting_id = m.id and a.kind = 'foto'
                                         and a.status = 'aktif' and a.deleted_at is null),
    'foto_dikecualikan', m.photo_exempt,
    'notulen', coalesce((select mi.status::text from public.minutes mi where mi.meeting_id = m.id), 'belum'),
    'notulen_final', exists (select 1 from public.minutes mi where mi.meeting_id = m.id and mi.status = 'disahkan')
  ) end
    from public.meetings m where m.id = p_meeting
$$;

-- ---------------------------------------------------------------------
-- Hak eksekusi
-- ---------------------------------------------------------------------
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.minutes_state(uuid)', 'public.get_minutes(uuid)', 'public.save_minutes(uuid, jsonb, timestamptz)',
    'public.submit_minutes(uuid, text)', 'public.withdraw_minutes(uuid)',
    'public.prepare_upload(uuid, public.file_kind, text, text, bigint, text)',
    'public.authorize_file(uuid, text)', 'public.delete_attachment(uuid)',
    'public.request_photo_exemption(uuid, text)', 'public.grant_photo_exemption(uuid, text)',
    'public.meeting_completeness(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

revoke execute on function public.complete_upload(uuid, uuid, text, bigint, text) from public, anon, authenticated;
grant execute on function public.complete_upload(uuid, uuid, text, bigint, text) to service_role;

revoke execute on all functions in schema private from anon;
