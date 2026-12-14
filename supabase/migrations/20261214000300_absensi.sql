-- =====================================================================
-- Modul 3: Absensi
--   * absensi internal (tombol hadir), manual oleh notulis/penyelenggara,
--   * link/QR absensi eksternal bertoken (hanya hash yang disimpan),
--   * penutupan absensi dan penetapan Pimpinan Rapat.
-- Peserta eksternal TIDAK memiliki akses ke tabel mana pun; satu-satunya jalur
-- adalah Edge Function attendance-public (service role) yang memanggil
-- public_attendance_info / public_attendance_submit.
-- =====================================================================

create type public.attendance_status as enum ('hadir', 'terlambat', 'izin', 'tidak_hadir');
create type public.attendance_method as enum ('login', 'token', 'manual', 'sistem');

insert into public.app_settings (key, value, description) values
  ('attendance_window',
   '{"open_before_minutes": 120, "close_after_minutes": 120, "late_after_minutes": 15}',
   'Jendela absensi: dibuka N menit sebelum rapat, ditutup otomatis N menit setelah rapat selesai; '
   'hadir lewat dari N menit setelah mulai dicatat terlambat.');

alter table public.meetings
  add column attendance_closed_at timestamptz,
  add column attendance_closed_by uuid references public.profiles (id) on delete restrict,
  add column chair_rule           text,
  add constraint meetings_chair_rule check (
    chair_rule is null or chair_rule in ('pimpinan_ditandai', 'level_unit_tertinggi', 'dipilih_penyelenggara')
  );

-- Kolom penutupan absensi hanya berubah lewat RPC (penanda app.meeting_rpc).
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
      or new.chair_rule is distinct from old.chair_rule
      or new.held_at is distinct from old.held_at
      or new.attendance_closed_at is distinct from old.attendance_closed_at
      or new.attendance_closed_by is distinct from old.attendance_closed_by
      or new.photo_exempt is distinct from old.photo_exempt
      or new.deleted_at is distinct from old.deleted_at)
     and coalesce(current_setting('app.meeting_rpc', true), '') <> 'on' then
    raise exception 'Kolom ini hanya dapat diubah melalui alur resmi aplikasi'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- Tabel
-- ---------------------------------------------------------------------
create table public.attendance (
  id              uuid primary key default gen_random_uuid(),
  meeting_id      uuid not null references public.meetings (id) on delete cascade,
  participant_id  uuid not null references public.meeting_participants (id) on delete cascade,
  status          public.attendance_status not null,
  method          public.attendance_method not null,
  checked_in_at   timestamptz,
  note            text,
  -- Tanda tangan sederhana (PNG data URL, maks ±150 KB). Pindah ke Storage di modul 4.
  signature_data  text,
  ip              inet,
  user_agent      text,
  recorded_by     uuid references public.profiles (id) on delete restrict,
  token_id        uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint attendance_unique unique (meeting_id, participant_id),
  constraint attendance_checked_in check (
    (status in ('hadir', 'terlambat')) = (checked_in_at is not null)
  ),
  constraint attendance_signature check (
    signature_data is null
    or (signature_data ~ '^data:image/png;base64,[A-Za-z0-9+/=]+$' and length(signature_data) <= 200000)
  ),
  constraint attendance_note_len check (note is null or length(note) <= 500),
  constraint attendance_ua_len check (user_agent is null or length(user_agent) <= 400)
);

create index attendance_meeting_status_idx on public.attendance (meeting_id, status);
create index attendance_participant_idx on public.attendance (participant_id);

create trigger attendance_set_updated_at
  before update on public.attendance
  for each row execute function private.set_updated_at();

create trigger attendance_audit
  after insert or update or delete on public.attendance
  for each row execute function audit.tg_row_change();

-- Token absensi eksternal. Token asli hanya dikembalikan sekali saat dibuat.
create table public.attendance_tokens (
  id              uuid primary key default gen_random_uuid(),
  meeting_id      uuid not null references public.meetings (id) on delete cascade,
  participant_id  uuid references public.meeting_participants (id) on delete cascade,
  token_hash      text not null unique,
  label           text,
  starts_at       timestamptz not null,
  expires_at      timestamptz not null,
  max_uses        int,
  used_count      int not null default 0,
  revoked_at      timestamptz,
  revoked_by      uuid references public.profiles (id) on delete restrict,
  created_by      uuid references public.profiles (id) on delete restrict,
  created_at      timestamptz not null default now(),
  constraint attendance_tokens_hash check (token_hash ~ '^[0-9a-f]{64}$'),
  constraint attendance_tokens_range check (expires_at > starts_at),
  constraint attendance_tokens_max_uses check (max_uses is null or max_uses > 0),
  constraint attendance_tokens_personal_single check (participant_id is null or max_uses = 1)
);

create index attendance_tokens_meeting_idx on public.attendance_tokens (meeting_id);
create index attendance_tokens_expires_idx on public.attendance_tokens (expires_at);

alter table public.attendance
  add constraint attendance_token_fk foreign key (token_id)
  references public.attendance_tokens (id) on delete set null;

create trigger attendance_tokens_audit
  after insert or update or delete on public.attendance_tokens
  for each row execute function audit.tg_row_change();

-- Batas laju form publik (per IP dan per token).
create table private.rate_hits (
  bucket  text not null,
  hit_at  timestamptz not null default now()
);
create index rate_hits_bucket_idx on private.rate_hits (bucket, hit_at);

-- Notifikasi baru: link absensi pribadi untuk peserta eksternal.
alter table public.notifications drop constraint notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type in (
  'undangan', 'perubahan_jadwal', 'pembatalan', 'penundaan', 'pengingat_rapat', 'link_absensi',
  'notulen_belum_final', 'tindak_lanjut_jatuh_tempo', 'tindak_lanjut_overdue', 'umum'
));

-- ---------------------------------------------------------------------
-- Helper
-- ---------------------------------------------------------------------
create or replace function private.attendance_setting(p_key text)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select (value ->> p_key)::int from public.app_settings where key = 'attendance_window'),
    case p_key when 'late_after_minutes' then 15 else 120 end
  )
$$;

-- Jendela absensi terbuka untuk rapat ini sekarang.
create or replace function private.attendance_open(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.meetings m
     where m.id = p_meeting
       and m.deleted_at is null
       and m.status in ('terjadwal', 'berlangsung')
       and m.attendance_closed_at is null
       and now() >= m.start_at - make_interval(mins => private.attendance_setting('open_before_minutes'))
       and now() <= m.end_at + make_interval(mins => private.attendance_setting('close_after_minutes'))
  )
$$;

-- Notulis rapat ini atau pengelola rapat: boleh mencatat absensi manual.
create or replace function private.can_record_attendance(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.can_manage_meeting(p_meeting)
      or (private.is_active_user() and exists (
            select 1 from public.meetings m
             where m.id = p_meeting and m.deleted_at is null and m.notulis_id = auth.uid()))
$$;

create or replace function private.checkin_status(p_meeting uuid, p_at timestamptz)
returns public.attendance_status
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when p_at > m.start_at + make_interval(mins => private.attendance_setting('late_after_minutes'))
             then 'terlambat'::public.attendance_status
           else 'hadir'::public.attendance_status
         end
    from public.meetings m where m.id = p_meeting
$$;

-- Rapat terjadwal otomatis menjadi "berlangsung" saat absensi pertama tercatat di jendela.
create or replace function private.mark_meeting_started(p_meeting uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('app.meeting_rpc', 'on', true);
  update public.meetings
     set status = 'berlangsung', held_at = coalesce(held_at, now())
   where id = p_meeting and status = 'terjadwal';
  perform set_config('app.meeting_rpc', 'off', true);
end;
$$;

create or replace function private.upsert_attendance(
  p_meeting     uuid,
  p_participant uuid,
  p_status      public.attendance_status,
  p_method      public.attendance_method,
  p_note        text default null,
  p_signature   text default null,
  p_ip          inet default null,
  p_ua          text default null,
  p_token       uuid default null
)
returns public.attendance
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.attendance;
begin
  insert into public.attendance (meeting_id, participant_id, status, method, checked_in_at, note,
                                 signature_data, ip, user_agent, recorded_by, token_id)
  values (p_meeting, p_participant, p_status, p_method,
          case when p_status in ('hadir', 'terlambat') then now() end,
          nullif(btrim(coalesce(p_note, '')), ''), p_signature, p_ip, left(p_ua, 400), auth.uid(), p_token)
  on conflict (meeting_id, participant_id) do update
     set status        = excluded.status,
         method        = excluded.method,
         checked_in_at = case
                           when excluded.status in ('hadir', 'terlambat')
                             then coalesce(public.attendance.checked_in_at, excluded.checked_in_at)
                         end,
         note          = excluded.note,
         signature_data = coalesce(excluded.signature_data, public.attendance.signature_data),
         ip            = coalesce(excluded.ip, public.attendance.ip),
         user_agent    = coalesce(excluded.user_agent, public.attendance.user_agent),
         recorded_by   = excluded.recorded_by,
         token_id      = coalesce(excluded.token_id, public.attendance.token_id)
  returning * into r;

  if p_status in ('hadir', 'terlambat') then
    perform private.mark_meeting_started(p_meeting);
  end if;
  return r;
end;
$$;

-- Token: 32 byte acak (dari dua UUID v4 = 244 bit acak) dalam base64url, 43 karakter.
create or replace function private.new_token()
returns text
language sql
volatile
set search_path = ''
as $$
  select translate(rtrim(encode(decode(
           replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
           'hex'), 'base64'), '='), '+/', '-_')
$$;

create or replace function private.token_hash(p_token text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
$$;

grant execute on all functions in schema private to authenticated, service_role;
revoke execute on all functions in schema private from anon;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.attendance enable row level security;
alter table public.attendance_tokens enable row level security;
alter table private.rate_hits enable row level security;

revoke all on public.attendance, public.attendance_tokens from anon;
revoke insert, update, delete, truncate on public.attendance, public.attendance_tokens from authenticated;
-- token_hash tidak perlu dibaca aplikasi.
revoke select on public.attendance_tokens from authenticated;
grant select (id, meeting_id, participant_id, label, starts_at, expires_at, max_uses, used_count,
              revoked_at, revoked_by, created_by, created_at)
  on public.attendance_tokens to authenticated;

create policy attendance_select on public.attendance
  for select to authenticated using (private.can_view_meeting(meeting_id));

create policy attendance_tokens_select on public.attendance_tokens
  for select to authenticated using (private.can_manage_meeting(meeting_id));

-- ---------------------------------------------------------------------
-- RPC untuk pengguna yang masuk
-- ---------------------------------------------------------------------

-- Peserta internal menandai dirinya hadir.
create or replace function public.check_in(p_meeting uuid)
returns public.attendance
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_participant uuid;
begin
  if not private.is_active_user() then
    raise exception 'Akun tidak aktif' using errcode = 'insufficient_privilege';
  end if;
  select id into v_participant from public.meeting_participants
   where meeting_id = p_meeting and user_id = auth.uid();
  if v_participant is null then
    raise exception 'Anda tidak terdaftar sebagai peserta rapat ini' using errcode = 'insufficient_privilege';
  end if;
  if not private.attendance_open(p_meeting) then
    raise exception 'Absensi belum dibuka atau sudah ditutup' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.attendance
              where participant_id = v_participant and status in ('hadir', 'terlambat')) then
    return (select a from public.attendance a where a.participant_id = v_participant);
  end if;
  return private.upsert_attendance(p_meeting, v_participant,
                                   private.checkin_status(p_meeting, now()), 'login');
end;
$$;

-- Peserta internal mengajukan izin (sebelum absensi ditutup).
create or replace function public.request_excuse(p_meeting uuid, p_note text)
returns public.attendance
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_participant uuid;
  m public.meetings;
begin
  select * into m from public.meetings where id = p_meeting and deleted_at is null;
  select id into v_participant from public.meeting_participants
   where meeting_id = p_meeting and user_id = auth.uid();
  if v_participant is null or not private.is_active_user() then
    raise exception 'Anda tidak terdaftar sebagai peserta rapat ini' using errcode = 'insufficient_privilege';
  end if;
  if m.status not in ('terjadwal', 'berlangsung', 'ditunda') or m.attendance_closed_at is not null then
    raise exception 'Izin tidak dapat diajukan untuk rapat ini' using errcode = 'check_violation';
  end if;
  if length(btrim(coalesce(p_note, ''))) = 0 then
    raise exception 'Alasan izin wajib diisi' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.attendance
              where participant_id = v_participant and status in ('hadir', 'terlambat')) then
    raise exception 'Anda sudah tercatat hadir' using errcode = 'check_violation';
  end if;
  return private.upsert_attendance(p_meeting, v_participant, 'izin', 'login', p_note);
end;
$$;

-- Notulis/penyelenggara mencatat atau mengoreksi absensi seorang peserta.
create or replace function public.record_attendance(
  p_participant uuid,
  p_status      public.attendance_status,
  p_note        text default null
)
returns public.attendance
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_meeting uuid;
  m public.meetings;
begin
  select meeting_id into v_meeting from public.meeting_participants where id = p_participant;
  if v_meeting is null or not private.can_record_attendance(v_meeting) then
    raise exception 'Anda tidak berwenang mencatat absensi rapat ini' using errcode = 'insufficient_privilege';
  end if;
  select * into m from public.meetings where id = v_meeting;
  if m.attendance_closed_at is not null then
    raise exception 'Absensi sudah ditutup' using errcode = 'check_violation';
  end if;
  if m.status not in ('terjadwal', 'berlangsung') then
    raise exception 'Absensi hanya dapat dicatat untuk rapat terjadwal atau berlangsung'
      using errcode = 'check_violation';
  end if;
  if p_status in ('hadir', 'terlambat') and now() < m.start_at
       - make_interval(mins => private.attendance_setting('open_before_minutes')) then
    raise exception 'Kehadiran belum dapat dicatat sebelum jendela absensi dibuka' using errcode = 'check_violation';
  end if;
  if p_status = 'izin' and length(btrim(coalesce(p_note, ''))) = 0 then
    raise exception 'Alasan izin wajib diisi' using errcode = 'check_violation';
  end if;
  return private.upsert_attendance(v_meeting, p_participant, p_status, 'manual', p_note);
end;
$$;

-- Kandidat Pimpinan Rapat dari peserta internal yang hadir, sesuai aturan:
--   1) peserta berperan pimpinan_rapat di rapat ini;
--   2) jika tidak ada, peserta dari unit dengan level tertinggi;
--   3) jika masih lebih dari satu, penyelenggara memilih.
create or replace function private.chair_candidates(p_meeting uuid)
returns table (user_id uuid, full_name text, unit_name text, rule text)
language sql
stable
security definer
set search_path = ''
as $$
  with present as (
    select mp.user_id, mp.role, p.full_name, u.name as unit_name, u.level
      from public.meeting_participants mp
      join public.attendance a on a.participant_id = mp.id and a.status in ('hadir', 'terlambat')
      join public.profiles p on p.id = mp.user_id
      left join public.units u on u.id = p.unit_id
     where mp.meeting_id = p_meeting and mp.user_id is not null
  ),
  marked as (select * from present where role = 'pimpinan_rapat'),
  top_level as (
    select * from present
     where not exists (select 1 from marked)
       and level is not null
       and level = (select max(level) from present)
  )
  select user_id, full_name, unit_name, 'pimpinan_ditandai' from marked
  union all
  select user_id, full_name, unit_name, 'level_unit_tertinggi' from top_level
$$;

create or replace function public.chair_candidates(p_meeting uuid)
returns table (user_id uuid, full_name text, unit_name text, rule text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.can_record_attendance(p_meeting) then
    raise exception 'Anda tidak berwenang' using errcode = 'insufficient_privilege';
  end if;
  return query select * from private.chair_candidates(p_meeting) c order by c.full_name;
end;
$$;

-- Ringkasan status absensi untuk UI (hindari perhitungan waktu di klien).
create or replace function public.attendance_state(p_meeting uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.can_view_meeting(p_meeting) then jsonb_build_object(
    'open', private.attendance_open(p_meeting),
    'closed', m.attendance_closed_at is not null,
    'closed_at', m.attendance_closed_at,
    'opens_at', m.start_at - make_interval(mins => private.attendance_setting('open_before_minutes')),
    'closes_at', m.end_at + make_interval(mins => private.attendance_setting('close_after_minutes')),
    'started', now() >= m.start_at,
    'can_record', private.can_record_attendance(p_meeting),
    'can_manage', private.can_manage_meeting(p_meeting),
    'my_participant_id', mp.id,
    'my_status', a.status
  ) end
    from public.meetings m
    left join public.meeting_participants mp on mp.meeting_id = m.id and mp.user_id = auth.uid()
    left join public.attendance a on a.participant_id = mp.id
   where m.id = p_meeting
$$;

-- Tutup absensi: peserta tanpa catatan menjadi tidak hadir, token dicabut,
-- Pimpinan Rapat ditetapkan, rapat masuk tahap notulensi.
create or replace function public.close_attendance(p_meeting uuid, p_chair uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.meetings;
  v_count int;
  v_rule  text;
  v_chair uuid;
  v_absent int;
begin
  if not private.can_record_attendance(p_meeting) then
    raise exception 'Anda tidak berwenang menutup absensi rapat ini' using errcode = 'insufficient_privilege';
  end if;
  select * into m from public.meetings where id = p_meeting for update;
  if m.attendance_closed_at is not null then
    raise exception 'Absensi sudah ditutup' using errcode = 'check_violation';
  end if;
  if m.status not in ('terjadwal', 'berlangsung') then
    raise exception 'Absensi hanya dapat ditutup untuk rapat terjadwal atau berlangsung'
      using errcode = 'check_violation';
  end if;
  if now() < m.start_at then
    raise exception 'Absensi belum dapat ditutup sebelum rapat dimulai' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.attendance
                  where meeting_id = p_meeting and status in ('hadir', 'terlambat')) then
    raise exception 'Belum ada peserta yang tercatat hadir' using errcode = 'check_violation';
  end if;

  select count(*), min(rule) into v_count, v_rule from private.chair_candidates(p_meeting);

  if p_chair is not null then
    if not exists (select 1 from private.chair_candidates(p_meeting) c where c.user_id = p_chair) then
      raise exception 'Pimpinan Rapat yang dipilih tidak memenuhi aturan penetapan'
        using errcode = 'check_violation';
    end if;
    v_chair := p_chair;
    v_rule := case when v_count > 1 then 'dipilih_penyelenggara' else v_rule end;
  elsif v_count = 1 then
    select c.user_id into v_chair from private.chair_candidates(p_meeting) c;
  elsif v_count = 0 then
    raise exception 'Tidak ada peserta internal hadir yang dapat menjadi Pimpinan Rapat'
      using errcode = 'check_violation';
  else
    raise exception 'Pilih Pimpinan Rapat: ada % kandidat yang setara', v_count
      using errcode = 'P0001', hint = 'PILIH_PIMPINAN';
  end if;

  insert into public.attendance (meeting_id, participant_id, status, method, recorded_by)
  select p_meeting, mp.id, 'tidak_hadir', 'sistem', auth.uid()
    from public.meeting_participants mp
   where mp.meeting_id = p_meeting
     and not exists (select 1 from public.attendance a where a.participant_id = mp.id);
  get diagnostics v_absent = row_count;

  update public.attendance_tokens
     set revoked_at = now(), revoked_by = auth.uid()
   where meeting_id = p_meeting and revoked_at is null;

  perform set_config('app.meeting_rpc', 'on', true);
  update public.meetings
     set attendance_closed_at = now(),
         attendance_closed_by = auth.uid(),
         chair_id = v_chair,
         chair_rule = v_rule,
         held_at = coalesce(held_at, start_at),
         status = 'notulensi'
   where id = p_meeting;
  perform set_config('app.meeting_rpc', 'off', true);

  return jsonb_build_object('chair_id', v_chair, 'rule', v_rule, 'marked_absent', v_absent);
end;
$$;

-- Buat link absensi eksternal. p_participant null = link umum per rapat (QR).
-- Mengembalikan token asli SEKALI; database hanya menyimpan hash SHA-256.
create or replace function private.issue_attendance_token(
  p_meeting     uuid,
  p_participant uuid,
  p_label       text,
  p_max_uses    int
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.meetings;
  v_token text := private.new_token();
  v_id uuid;
  v_starts timestamptz;
  v_expires timestamptz;
begin
  select * into m from public.meetings where id = p_meeting;
  v_starts := m.start_at - make_interval(mins => private.attendance_setting('open_before_minutes'));
  v_expires := m.end_at + make_interval(mins => private.attendance_setting('close_after_minutes'));
  insert into public.attendance_tokens (meeting_id, participant_id, token_hash, label, starts_at, expires_at,
                                        max_uses, created_by)
  values (p_meeting, p_participant, private.token_hash(v_token), nullif(btrim(coalesce(p_label, '')), ''),
          v_starts, v_expires, case when p_participant is not null then 1 else p_max_uses end, auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_token, 'starts_at', v_starts, 'expires_at', v_expires);
end;
$$;

create or replace function public.create_attendance_token(
  p_meeting  uuid,
  p_label    text default null,
  p_max_uses int default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.meetings;
begin
  if not private.can_manage_meeting(p_meeting) then
    raise exception 'Anda tidak berwenang membuat link absensi rapat ini' using errcode = 'insufficient_privilege';
  end if;
  select * into m from public.meetings where id = p_meeting;
  if m.status not in ('terjadwal', 'berlangsung') or m.attendance_closed_at is not null then
    raise exception 'Link absensi hanya dapat dibuat untuk rapat terjadwal atau berlangsung yang absensinya belum ditutup'
      using errcode = 'check_violation';
  end if;
  if p_max_uses is not null and (p_max_uses < 1 or p_max_uses > 1000) then
    raise exception 'Batas pemakaian harus antara 1 dan 1000' using errcode = 'check_violation';
  end if;
  return private.issue_attendance_token(p_meeting, null, p_label, p_max_uses);
end;
$$;

create or replace function public.revoke_attendance_token(p_token_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_meeting uuid;
begin
  select meeting_id into v_meeting from public.attendance_tokens where id = p_token_id;
  if v_meeting is null or not private.can_manage_meeting(v_meeting) then
    raise exception 'Anda tidak berwenang mencabut link ini' using errcode = 'insufficient_privilege';
  end if;
  update public.attendance_tokens
     set revoked_at = now(), revoked_by = auth.uid()
   where id = p_token_id and revoked_at is null;
end;
$$;

-- Kirim link absensi pribadi ke peserta eksternal yang punya email dan belum hadir.
-- Link lama yang masih aktif untuk peserta itu dicabut lebih dulu.
create or replace function public.send_external_attendance_links(p_meeting uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.meetings;
  r record;
  v_tok jsonb;
  v_count int := 0;
begin
  if not private.can_manage_meeting(p_meeting) then
    raise exception 'Anda tidak berwenang' using errcode = 'insufficient_privilege';
  end if;
  select * into m from public.meetings where id = p_meeting;
  if m.status not in ('terjadwal', 'berlangsung') or m.attendance_closed_at is not null then
    raise exception 'Link absensi hanya dapat dikirim untuk rapat terjadwal atau berlangsung'
      using errcode = 'check_violation';
  end if;

  for r in
    select mp.id, mp.ext_name, mp.ext_email
      from public.meeting_participants mp
     where mp.meeting_id = p_meeting
       and mp.user_id is null
       and mp.ext_email is not null
       and not exists (select 1 from public.attendance a
                        where a.participant_id = mp.id and a.status in ('hadir', 'terlambat'))
  loop
    update public.attendance_tokens
       set revoked_at = now(), revoked_by = auth.uid()
     where participant_id = r.id and revoked_at is null;

    v_tok := private.issue_attendance_token(p_meeting, r.id, 'Link pribadi ' || r.ext_name, 1);

    insert into public.notifications (email, channel, type, meeting_id, title, body, link, dedupe_key)
    values (r.ext_email, 'email', 'link_absensi', p_meeting,
            'Link daftar hadir: ' || m.title,
            'Yth. ' || r.ext_name || ',' || E'\n\n'
              || 'Silakan isi daftar hadir rapat berikut melalui tombol di bawah. Link ini khusus untuk Anda, '
              || 'hanya dapat dipakai sekali, dan berlaku sampai '
              || private.fmt_waktu((v_tok ->> 'expires_at')::timestamptz) || '.' || E'\n\n'
              || m.title || E'\n' || private.meeting_summary(m),
            '/hadir/' || (v_tok ->> 'token'),
            'link_absensi:' || (v_tok ->> 'id'));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- Link absensi berisi token asli; hapus dari antrean setelah selesai diproses.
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
         scheduled_at = case when p_ok then scheduled_at else now() + make_interval(mins => 5 * attempts) end,
         link = case when type = 'link_absensi' and (p_ok or attempts >= 5) then null else link end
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

-- Penutupan otomatis: rapat yang jendela absensinya sudah lewat tetapi belum ditutup
-- (dijalankan pg_cron). Hanya bila pimpinan dapat ditetapkan tanpa pilihan manusia;
-- selain itu penyelenggara diberi notifikasi.
create or replace function private.auto_close_attendance()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_count int;
  v_done int := 0;
begin
  for r in
    select m.id, m.title, m.organizer_id, m.notulis_id
      from public.meetings m
     where m.deleted_at is null
       and m.status in ('terjadwal', 'berlangsung')
       and m.attendance_closed_at is null
       and now() > m.end_at + make_interval(mins => private.attendance_setting('close_after_minutes'))
  loop
    select count(*) into v_count from private.chair_candidates(r.id);
    if v_count = 1 then
      begin
        perform set_config('request.jwt.claims',
                           json_build_object('sub', r.organizer_id, 'role', 'authenticated')::text, true);
        perform public.close_attendance(r.id);
        v_done := v_done + 1;
      exception when others then
        raise warning 'Gagal menutup absensi rapat %: %', r.id, sqlerrm;
      end;
      perform set_config('request.jwt.claims', '', true);
    else
      insert into public.notifications (user_id, channel, type, meeting_id, title, body, link, status, sent_at, dedupe_key)
      select u, 'in_app', 'umum', r.id, 'Absensi belum ditutup: ' || r.title,
             case when v_count = 0 then 'Belum ada Pimpinan Rapat yang hadir tercatat. Lengkapi absensi lalu tutup.'
                  else 'Ada beberapa kandidat Pimpinan Rapat. Pilih salah satu saat menutup absensi.' end,
             '/rapat/' || r.id || '/absensi', 'terkirim', now(), 'tutup_absensi:' || r.id || ':' || u
        from unnest(array[r.organizer_id, r.notulis_id]) as u
       where u is not null
      on conflict (dedupe_key) where dedupe_key is not null do nothing;
    end if;
  end loop;
  return v_done;
end;
$$;

-- ---------------------------------------------------------------------
-- RPC khusus Edge Function attendance-public (service role saja)
-- ---------------------------------------------------------------------
create or replace function private.rate_limited(p_bucket text, p_max int, p_window interval)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hits int;
begin
  delete from private.rate_hits where hit_at < now() - interval '1 day';
  select count(*) into v_hits from private.rate_hits where bucket = p_bucket and hit_at > now() - p_window;
  if v_hits >= p_max then
    return true;
  end if;
  insert into private.rate_hits (bucket) values (p_bucket);
  return false;
end;
$$;

-- Dipanggil Edge Function dalam transaksi terpisah SEBELUM info/submit, agar hitungan
-- tetap tersimpan walaupun permintaan berikutnya gagal. true = boleh lanjut.
create or replace function public.public_rate_check(p_bucket text, p_max int, p_window_seconds int)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select not private.rate_limited(left(p_bucket, 120), p_max, make_interval(secs => p_window_seconds))
$$;

-- Validasi token; kembalikan baris token + rapat, atau galat dengan kode yang bisa dibaca UI.
create or replace function private.resolve_token(p_token text)
returns public.attendance_tokens
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.attendance_tokens;
  m public.meetings;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then
    raise exception 'TOKEN_TIDAK_VALID' using errcode = 'P0001';
  end if;
  select * into t from public.attendance_tokens where token_hash = private.token_hash(p_token);
  if t.id is null then
    raise exception 'TOKEN_TIDAK_VALID' using errcode = 'P0001';
  end if;
  if t.revoked_at is not null then
    raise exception 'TOKEN_DICABUT' using errcode = 'P0001';
  end if;
  if now() < t.starts_at then
    raise exception 'TOKEN_BELUM_BERLAKU' using errcode = 'P0001';
  end if;
  if now() > t.expires_at then
    raise exception 'TOKEN_KEDALUWARSA' using errcode = 'P0001';
  end if;
  if t.max_uses is not null and t.used_count >= t.max_uses then
    raise exception 'TOKEN_HABIS' using errcode = 'P0001';
  end if;
  select * into m from public.meetings where id = t.meeting_id;
  if m.deleted_at is not null or m.status not in ('terjadwal', 'berlangsung') or m.attendance_closed_at is not null then
    raise exception 'ABSENSI_DITUTUP' using errcode = 'P0001';
  end if;
  return t;
end;
$$;

-- Informasi minimum untuk form publik: judul, waktu, tempat. Tidak ada data peserta lain.
create or replace function public.public_attendance_info(p_token text, p_ip text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.attendance_tokens;
  m public.meetings;
  p public.meeting_participants;
begin
  t := private.resolve_token(p_token);
  select * into m from public.meetings where id = t.meeting_id;
  if t.participant_id is not null then
    select * into p from public.meeting_participants where id = t.participant_id;
  end if;
  return jsonb_build_object(
    'title', m.title,
    'start_at', m.start_at,
    'end_at', m.end_at,
    'location', m.location,
    'personal', t.participant_id is not null,
    'name', p.ext_name,
    'org', p.ext_org,
    'position', p.ext_position
  );
end;
$$;

-- Simpan absensi eksternal. p: {name, org, position, email, phone, signature}.
create or replace function public.public_attendance_submit(
  p_token text,
  p       jsonb,
  p_ip    text default null,
  p_ua    text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.attendance_tokens;
  v_participant uuid;
  v_name  text := btrim(coalesce(p ->> 'name', ''));
  v_org   text := nullif(btrim(coalesce(p ->> 'org', '')), '');
  v_pos   text := nullif(btrim(coalesce(p ->> 'position', '')), '');
  v_email text := nullif(lower(btrim(coalesce(p ->> 'email', ''))), '');
  v_phone text := nullif(btrim(coalesce(p ->> 'phone', '')), '');
  v_sig   text := nullif(p ->> 'signature', '');
  v_ip    inet;
  a public.attendance;
begin
  begin
    v_ip := p_ip::inet;
  exception when others then
    v_ip := null;
  end;

  -- Kunci baris token agar kuota pemakaian tidak terlampaui saat kiriman bersamaan.
  t := private.resolve_token(p_token);
  perform 1 from public.attendance_tokens where id = t.id for update;
  t := private.resolve_token(p_token);

  if v_sig is null then
    raise exception 'TANDA_TANGAN_WAJIB' using errcode = 'P0001';
  end if;

  if t.participant_id is not null then
    v_participant := t.participant_id;
    update public.meeting_participants
       set ext_org = coalesce(v_org, ext_org),
           ext_position = coalesce(v_pos, ext_position),
           ext_phone = coalesce(v_phone, ext_phone)
     where id = v_participant;
  else
    if length(v_name) < 2 or length(v_name) > 150 then
      raise exception 'NAMA_WAJIB' using errcode = 'P0001';
    end if;
    if v_org is null then
      raise exception 'INSTANSI_WAJIB' using errcode = 'P0001';
    end if;
    if v_email is not null and v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
      raise exception 'EMAIL_TIDAK_VALID' using errcode = 'P0001';
    end if;
    if coalesce(length(v_org), 0) > 200 or coalesce(length(v_pos), 0) > 150
       or coalesce(length(v_phone), 0) > 30 or coalesce(length(v_email), 0) > 200 then
      raise exception 'ISIAN_TERLALU_PANJANG' using errcode = 'P0001';
    end if;

    -- Cocokkan dengan peserta eksternal terdaftar (email, lalu nama persis); jika tidak ada, tambahkan.
    select mp.id into v_participant
      from public.meeting_participants mp
     where mp.meeting_id = t.meeting_id and mp.user_id is null
       and ((v_email is not null and lower(mp.ext_email) = v_email)
            or (v_email is null and lower(btrim(mp.ext_name)) = lower(v_name)))
     order by mp.created_at
     limit 1;

    if v_participant is null then
      insert into public.meeting_participants (meeting_id, ext_name, ext_org, ext_position, ext_email, ext_phone, role)
      values (t.meeting_id, v_name, v_org, v_pos, v_email, v_phone, 'peserta')
      returning id into v_participant;
    else
      update public.meeting_participants
         set ext_org = coalesce(v_org, ext_org),
             ext_position = coalesce(v_pos, ext_position),
             ext_phone = coalesce(v_phone, ext_phone)
       where id = v_participant;
    end if;
  end if;

  if exists (select 1 from public.attendance
              where participant_id = v_participant and status in ('hadir', 'terlambat')) then
    raise exception 'SUDAH_HADIR' using errcode = 'P0001';
  end if;

  a := private.upsert_attendance(t.meeting_id, v_participant,
                                 private.checkin_status(t.meeting_id, now()), 'token',
                                 null, v_sig, v_ip, p_ua, t.id);
  update public.attendance_tokens set used_count = used_count + 1 where id = t.id;

  return jsonb_build_object('status', a.status, 'checked_in_at', a.checked_in_at);
end;
$$;

-- ---------------------------------------------------------------------
-- Hak eksekusi
-- ---------------------------------------------------------------------
revoke execute on function public.check_in(uuid) from public, anon;
revoke execute on function public.attendance_state(uuid) from public, anon;
grant execute on function public.attendance_state(uuid) to authenticated;
revoke execute on function public.request_excuse(uuid, text) from public, anon;
revoke execute on function public.record_attendance(uuid, public.attendance_status, text) from public, anon;
revoke execute on function public.chair_candidates(uuid) from public, anon;
revoke execute on function public.close_attendance(uuid, uuid) from public, anon;
revoke execute on function public.create_attendance_token(uuid, text, int) from public, anon;
revoke execute on function public.revoke_attendance_token(uuid) from public, anon;
revoke execute on function public.send_external_attendance_links(uuid) from public, anon;
grant execute on function public.check_in(uuid) to authenticated;
grant execute on function public.request_excuse(uuid, text) to authenticated;
grant execute on function public.record_attendance(uuid, public.attendance_status, text) to authenticated;
grant execute on function public.chair_candidates(uuid) to authenticated;
grant execute on function public.close_attendance(uuid, uuid) to authenticated;
grant execute on function public.create_attendance_token(uuid, text, int) to authenticated;
grant execute on function public.revoke_attendance_token(uuid) to authenticated;
grant execute on function public.send_external_attendance_links(uuid) to authenticated;

revoke execute on function public.public_attendance_info(text, text) from public, anon, authenticated;
revoke execute on function public.public_attendance_submit(text, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.public_attendance_info(text, text) to service_role;
revoke execute on function public.public_rate_check(text, int, int) from public, anon, authenticated;
grant execute on function public.public_rate_check(text, int, int) to service_role;
grant execute on function public.public_attendance_submit(text, jsonb, text, text) to service_role;

revoke execute on function public.complete_email_notification(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.complete_email_notification(uuid, boolean, text) to service_role;

revoke execute on all functions in schema private from anon;

-- Penutupan otomatis tiap 15 menit bila pg_cron tersedia.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('tutup-absensi-otomatis', '*/15 * * * *', 'select private.auto_close_attendance()');
  end if;
end;
$$;
