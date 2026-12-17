-- =====================================================================
-- Modul 5–8: Persetujuan, tindak lanjut, arsip, laporan
--   * Pimpinan Rapat mengesahkan atau mengembalikan notulen; pengesahan dicatat
--     tidak dapat diubah, dengan hash dokumen final dan adapter tanda tangan
--     (saat ini 'internal'; PSrE/BSrE dapat dipasang tanpa mengubah skema),
--   * distribusi notulen final ke peserta internal,
--   * tindak lanjut per rapat dengan riwayat progres dan pengingat jatuh tempo,
--   * arsip: masa retensi 10 tahun, izin akses oleh Admin Pusat, usulan
--     pemusnahan (SIMRS/Admin) dengan persetujuan Admin Pusat lain,
--   * laporan kelengkapan dokumentasi dan ekspor yang dicatat audit.
-- =====================================================================

alter table public.notifications drop constraint notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type in (
  'undangan', 'perubahan_jadwal', 'pembatalan', 'penundaan', 'pengingat_rapat', 'link_absensi',
  'pengesahan_notulen', 'pengecualian_foto',
  'notulen_belum_final', 'tindak_lanjut_jatuh_tempo', 'tindak_lanjut_overdue', 'umum',
  'notulen_disahkan', 'notulen_dikembalikan', 'tindak_lanjut_baru', 'izin_akses', 'pemusnahan'
));

-- Notifikasi in-app + email untuk satu pengguna internal.
create or replace function private.notify_user(
  p_user    uuid,
  p_type    text,
  p_meeting uuid,
  p_title   text,
  p_body    text,
  p_link    text,
  p_dedupe  text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
begin
  if p_user is null then
    return;
  end if;
  select email into v_email from public.profiles where id = p_user and is_active;
  if not found then
    return;
  end if;
  insert into public.notifications (user_id, channel, type, meeting_id, title, body, link, status, sent_at, dedupe_key)
  values (p_user, 'in_app', p_type, p_meeting, p_title, p_body, p_link, 'terkirim', now(), p_dedupe || ':app:' || p_user)
  on conflict (dedupe_key) where dedupe_key is not null do nothing;
  if v_email is not null then
    insert into public.notifications (user_id, email, channel, type, meeting_id, title, body, link, dedupe_key)
    values (p_user, v_email, 'email', p_type, p_meeting, p_title, p_body, p_link, p_dedupe || ':mail:' || p_user)
    on conflict (dedupe_key) where dedupe_key is not null do nothing;
  end if;
end;
$$;

-- =====================================================================
-- Modul 5: Persetujuan
-- =====================================================================
create table public.minutes_approvals (
  id                  uuid primary key default gen_random_uuid(),
  minutes_id          uuid not null references public.minutes (id) on delete restrict,
  meeting_id          uuid not null references public.meetings (id) on delete restrict,
  version             int not null,
  decision            text not null,
  note                text,
  content_hash        text not null,
  document_hash       text,
  signature_provider  text not null default 'internal',
  signature_ref       text,
  decided_by          uuid not null references public.profiles (id) on delete restrict,
  decided_at          timestamptz not null default now(),
  constraint minutes_approvals_decision check (decision in ('disahkan', 'dikembalikan')),
  constraint minutes_approvals_note check (decision = 'disahkan' or length(btrim(coalesce(note, ''))) > 0),
  constraint minutes_approvals_hash check (decision = 'dikembalikan' or document_hash ~ '^[0-9a-f]{64}$')
);

create index minutes_approvals_meeting_idx on public.minutes_approvals (meeting_id, decided_at desc);
create unique index minutes_approvals_document_hash_key on public.minutes_approvals (document_hash)
  where document_hash is not null;

create trigger minutes_approvals_immutable
  before update or delete on public.minutes_approvals
  for each row execute function private.tg_immutable();

alter table public.minutes_approvals enable row level security;
revoke all on public.minutes_approvals from anon;
revoke insert, update, delete, truncate on public.minutes_approvals from authenticated;
create policy minutes_approvals_select on public.minutes_approvals
  for select to authenticated using (private.can_view_minutes(meeting_id));

-- Hanya Pimpinan Rapat yang ditetapkan pada rapat.
create or replace function private.is_chair(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_active_user() and exists (
    select 1 from public.meetings m
     where m.id = p_meeting and m.deleted_at is null and m.chair_id = auth.uid()
  )
$$;

-- Isi kanonik dokumen final. Hash-nya dicetak di dokumen dan dapat diverifikasi.
create or replace function private.final_document_payload(p_meeting uuid, p_version int, p_by uuid, p_at timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'nomor', m.number,
    'judul', m.title,
    'mulai', m.start_at,
    'selesai', m.end_at,
    'tempat', m.location,
    'klasifikasi', m.security_class,
    'versi', p_version,
    'isi', mi.content,
    'hash_isi', mi.content_hash,
    'disahkan_oleh', p_by,
    'disahkan_pada', p_at
  )
    from public.meetings m
    join public.minutes mi on mi.meeting_id = m.id
   where m.id = p_meeting
$$;

-- Distribusi: peserta internal, penyelenggara, dan notulis.
create or replace function private.distribution_users(p_meeting uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select mp.user_id from public.meeting_participants mp
   where mp.meeting_id = p_meeting and mp.user_id is not null
  union
  select m.organizer_id from public.meetings m where m.id = p_meeting
  union
  select m.notulis_id from public.meetings m where m.id = p_meeting and m.notulis_id is not null
$$;

create or replace function public.approve_minutes(p_meeting uuid, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.meetings;
  mi public.minutes;
  v_at timestamptz := now();
  v_doc text;
  v_held date;
  u uuid;
begin
  if not private.is_chair(p_meeting) then
    raise exception 'Hanya Pimpinan Rapat yang dapat mengesahkan notulen' using errcode = 'insufficient_privilege';
  end if;
  select * into m from public.meetings where id = p_meeting for update;
  select * into mi from public.minutes where meeting_id = p_meeting for update;
  if mi.id is null or mi.status <> 'diajukan' or m.status <> 'menunggu_pengesahan' then
    raise exception 'Notulen tidak sedang menunggu pengesahan' using errcode = 'check_violation';
  end if;

  v_doc := private.content_hash(private.final_document_payload(p_meeting, mi.version, auth.uid(), v_at));

  update public.minutes set status = 'disahkan', finalized_at = v_at, return_note = null where id = mi.id;

  insert into public.minutes_approvals (minutes_id, meeting_id, version, decision, note, content_hash,
                                        document_hash, decided_by, decided_at)
  values (mi.id, p_meeting, mi.version, 'disahkan', nullif(btrim(coalesce(p_note, '')), ''), mi.content_hash,
          v_doc, auth.uid(), v_at);

  v_held := (coalesce(m.held_at, m.start_at) at time zone 'Asia/Jakarta')::date;
  perform set_config('app.meeting_rpc', 'on', true);
  update public.meetings
     set status = 'final',
         retain_until = (v_held + interval '10 years')::date,
         destroy_eligible_at = (v_held + interval '10 years 1 month')::date
   where id = p_meeting;
  perform set_config('app.meeting_rpc', 'off', true);

  perform audit.write('approve', 'minutes', mi.id::text, p_meeting,
                      jsonb_build_object('status', 'diajukan'),
                      jsonb_build_object('status', 'disahkan', 'versi', mi.version, 'hash_dokumen', v_doc,
                                         'tanda_tangan', 'internal'));
  perform audit.write('sign', 'minutes', mi.id::text, p_meeting, null,
                      jsonb_build_object('provider', 'internal', 'hash_dokumen', v_doc));

  for u in select * from private.distribution_users(p_meeting) loop
    perform private.notify_user(u, 'notulen_disahkan', p_meeting,
      'Notulen disahkan: ' || m.title,
      'Notulen rapat ' || m.number || ' telah disahkan Pimpinan Rapat dan dapat dibaca di aplikasi.',
      '/rapat/' || p_meeting || '/notulen/final',
      'disahkan:' || mi.id || ':' || mi.version);
  end loop;

  return jsonb_build_object('version', mi.version, 'document_hash', v_doc);
end;
$$;

create or replace function public.return_minutes(p_meeting uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.meetings;
  mi public.minutes;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not private.is_chair(p_meeting) then
    raise exception 'Hanya Pimpinan Rapat yang dapat mengembalikan notulen' using errcode = 'insufficient_privilege';
  end if;
  if v_note is null then
    raise exception 'Tuliskan catatan perbaikan untuk notulis' using errcode = 'check_violation';
  end if;
  select * into m from public.meetings where id = p_meeting for update;
  select * into mi from public.minutes where meeting_id = p_meeting for update;
  if mi.id is null or mi.status <> 'diajukan' then
    raise exception 'Notulen tidak sedang menunggu pengesahan' using errcode = 'check_violation';
  end if;

  update public.minutes set status = 'revisi', return_note = v_note where id = mi.id;
  insert into public.minutes_approvals (minutes_id, meeting_id, version, decision, note, content_hash, decided_by)
  values (mi.id, p_meeting, mi.version, 'dikembalikan', v_note, mi.content_hash, auth.uid());

  perform set_config('app.meeting_rpc', 'on', true);
  update public.meetings set status = 'notulensi' where id = p_meeting and status = 'menunggu_pengesahan';
  perform set_config('app.meeting_rpc', 'off', true);

  perform audit.write('reject', 'minutes', mi.id::text, p_meeting,
                      jsonb_build_object('status', 'diajukan'),
                      jsonb_build_object('status', 'revisi', 'versi', mi.version, 'catatan', v_note));

  perform private.notify_user(coalesce(mi.submitted_by, m.notulis_id), 'notulen_dikembalikan', p_meeting,
    'Notulen perlu diperbaiki: ' || m.title,
    'Pimpinan Rapat mengembalikan notulen versi ' || mi.version || '. Catatan: ' || v_note,
    '/rapat/' || p_meeting || '/notulen',
    'dikembalikan:' || mi.id || ':' || mi.version);
  if m.notulis_id is distinct from coalesce(mi.submitted_by, m.notulis_id) then
    perform private.notify_user(m.notulis_id, 'notulen_dikembalikan', p_meeting,
      'Notulen perlu diperbaiki: ' || m.title,
      'Pimpinan Rapat mengembalikan notulen versi ' || mi.version || '. Catatan: ' || v_note,
      '/rapat/' || p_meeting || '/notulen',
      'dikembalikan:' || mi.id || ':' || mi.version);
  end if;
end;
$$;

-- Daftar persetujuan: menunggu saya, dan notulen yang saya ajukan/kelola.
create or replace function public.approval_inbox()
returns table (
  meeting_id uuid, number text, title text, start_at timestamptz, unit_name text,
  minutes_status text, version int, submitted_at timestamptz, submitted_by_name text,
  chair_name text, is_mine boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.number, m.title, m.start_at, u.name,
         mi.status::text, mi.version, mi.submitted_at, sp.full_name, cp.full_name,
         m.chair_id = auth.uid()
    from public.minutes mi
    join public.meetings m on m.id = mi.meeting_id and m.deleted_at is null
    join public.units u on u.id = m.unit_id
    left join public.profiles sp on sp.id = mi.submitted_by
    left join public.profiles cp on cp.id = m.chair_id
   where private.is_active_user()
     and mi.status in ('diajukan', 'revisi', 'disahkan')
     and (m.chair_id = auth.uid() or m.notulis_id = auth.uid() or m.organizer_id = auth.uid()
          or (private.is_admin() and mi.status = 'diajukan'))
   order by (mi.status = 'diajukan' and m.chair_id = auth.uid()) desc, mi.submitted_at desc nulls last
   limit 200
$$;

-- Dokumen final untuk dibaca/dicetak. Setiap pembukaan dicatat audit.
create or replace function public.final_document(p_meeting uuid, p_mode text default 'view')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.meetings;
  mi public.minutes;
  a public.minutes_approvals;
begin
  if not private.can_view_minutes(p_meeting) then
    raise exception 'Anda tidak berhak membaca notulen rapat ini' using errcode = 'insufficient_privilege';
  end if;
  select * into m from public.meetings where id = p_meeting;
  select * into mi from public.minutes where meeting_id = p_meeting;
  if mi.status is distinct from 'disahkan' then
    return null;
  end if;
  select * into a from public.minutes_approvals
   where meeting_id = p_meeting and decision = 'disahkan' order by decided_at desc limit 1;

  perform audit.write(case when p_mode = 'print' then 'print' else 'view' end,
                      'notulen_final', mi.id::text, p_meeting, null,
                      jsonb_build_object('hash_dokumen', a.document_hash));

  return jsonb_build_object(
    'number', m.number,
    'title', m.title,
    'type', m.type,
    'security_class', m.security_class,
    'start_at', m.start_at,
    'end_at', m.end_at,
    'location', m.location,
    'unit_name', (select name from public.units where id = m.unit_id),
    'organizer_name', (select full_name from public.profiles where id = m.organizer_id),
    'notulis_name', (select full_name from public.profiles where id = m.notulis_id),
    'chair_name', (select full_name from public.profiles where id = a.decided_by),
    'chair_jabatan', (select jabatan from public.profiles where id = a.decided_by),
    'version', mi.version,
    'content', mi.content,
    'content_hash', mi.content_hash,
    'document_hash', a.document_hash,
    'signature_provider', a.signature_provider,
    'approved_at', a.decided_at,
    'approval_note', a.note,
    'attendance', coalesce((
      select jsonb_agg(jsonb_build_object(
               'name', coalesce(p.full_name, mp.ext_name),
               'unit', coalesce(pu.name, mp.ext_org),
               'status', at.status) order by coalesce(p.full_name, mp.ext_name))
        from public.meeting_participants mp
        left join public.profiles p on p.id = mp.user_id
        left join public.units pu on pu.id = p.unit_id
        left join public.attendance at on at.participant_id = mp.id
       where mp.meeting_id = p_meeting), '[]'::jsonb)
  );
end;
$$;

-- Verifikasi hash dokumen final yang tercetak.
create or replace function public.verify_document(p_hash text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when a.id is null then jsonb_build_object('valid', false)
         else jsonb_build_object(
           'valid', true, 'number', m.number, 'title', m.title, 'version', a.version,
           'approved_at', a.decided_at,
           'meeting_id', case when private.can_view_minutes(m.id) then m.id end) end
    from (select 1) x
    left join public.minutes_approvals a on a.document_hash = lower(btrim(p_hash)) and a.decision = 'disahkan'
    left join public.meetings m on m.id = a.meeting_id
   where private.is_active_user()
$$;

-- =====================================================================
-- Modul 6: Tindak lanjut
-- =====================================================================
create type public.action_status as enum ('terbuka', 'proses', 'selesai', 'dibatalkan');

create table public.action_items (
  id                uuid primary key default gen_random_uuid(),
  meeting_id        uuid not null references public.meetings (id) on delete restrict,
  agenda_item_id    uuid references public.meeting_agenda_items (id) on delete set null,
  title             text not null,
  detail            text,
  assignee_id       uuid references public.profiles (id) on delete restrict,
  assignee_unit_id  uuid references public.units (id) on delete restrict,
  due_date          date not null,
  status            public.action_status not null default 'terbuka',
  progress          int not null default 0,
  last_note         text,
  completed_at      timestamptz,
  created_by        uuid not null references public.profiles (id) on delete restrict,
  updated_by        uuid references public.profiles (id) on delete restrict,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint action_items_title check (length(btrim(title)) between 1 and 300),
  constraint action_items_detail check (detail is null or length(detail) <= 4000),
  constraint action_items_assignee check (num_nonnulls(assignee_id, assignee_unit_id) >= 1),
  constraint action_items_progress check (progress between 0 and 100),
  constraint action_items_done check ((status = 'selesai') = (completed_at is not null))
);

create index action_items_meeting_idx on public.action_items (meeting_id);
create index action_items_assignee_idx on public.action_items (assignee_id, status);
create index action_items_unit_idx on public.action_items (assignee_unit_id, status);
create index action_items_due_idx on public.action_items (due_date) where status in ('terbuka', 'proses');

create trigger action_items_set_updated_at
  before update on public.action_items
  for each row execute function private.set_updated_at();
create trigger action_items_audit
  after insert or update or delete on public.action_items
  for each row execute function audit.tg_row_change();

create table public.action_item_updates (
  id              uuid primary key default gen_random_uuid(),
  action_item_id  uuid not null references public.action_items (id) on delete restrict,
  status          public.action_status not null,
  progress        int not null,
  note            text,
  created_by      uuid not null references public.profiles (id) on delete restrict,
  created_at      timestamptz not null default now()
);
create index action_item_updates_item_idx on public.action_item_updates (action_item_id, created_at desc);
create trigger action_item_updates_immutable
  before update or delete on public.action_item_updates
  for each row execute function private.tg_immutable();

create or replace function private.can_view_action(p_item uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_active_user() and exists (
    select 1 from public.action_items a
     where a.id = p_item
       and (private.can_view_meeting(a.meeting_id)
            or a.assignee_id = auth.uid()
            or (a.assignee_unit_id is not null and private.unit_in_scope(a.assignee_unit_id)))
  )
$$;

-- Notulis/pengelola rapat menyusun tindak lanjut setelah rapat berlangsung.
create or replace function private.can_plan_actions(p_meeting uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.can_write_minutes(p_meeting) and exists (
    select 1 from public.meetings m
     where m.id = p_meeting
       and m.status in ('berlangsung', 'notulensi', 'menunggu_pengesahan', 'final', 'diarsipkan')
  )
$$;

create or replace function private.can_update_action(p_item uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_active_user() and exists (
    select 1 from public.action_items a
     where a.id = p_item
       and (a.assignee_id = auth.uid()
            or (a.assignee_unit_id is not null and private.current_unit_id() = a.assignee_unit_id)
            or private.can_plan_actions(a.meeting_id))
  )
$$;

alter table public.action_items enable row level security;
alter table public.action_item_updates enable row level security;
revoke all on public.action_items, public.action_item_updates from anon;
revoke insert, update, delete, truncate on public.action_items, public.action_item_updates from authenticated;
create policy action_items_select on public.action_items
  for select to authenticated using (private.can_view_action(id));
create policy action_item_updates_select on public.action_item_updates
  for select to authenticated using (private.can_view_action(action_item_id));

create or replace function public.save_action_item(
  p_id            uuid,
  p_meeting       uuid,
  p_title         text,
  p_detail        text,
  p_agenda        uuid,
  p_assignee      uuid,
  p_assignee_unit uuid,
  p_due           date
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.action_items;
  m public.meetings;
  v_id uuid;
begin
  if p_id is not null then
    select * into a from public.action_items where id = p_id for update;
    if a.id is null then
      raise exception 'Tindak lanjut tidak ditemukan' using errcode = 'no_data_found';
    end if;
    p_meeting := a.meeting_id;
  end if;
  if not private.can_plan_actions(p_meeting) then
    raise exception 'Hanya notulis atau penyelenggara yang dapat menyusun tindak lanjut setelah rapat berlangsung'
      using errcode = 'insufficient_privilege';
  end if;
  if length(btrim(coalesce(p_title, ''))) = 0 then
    raise exception 'Uraian tindak lanjut wajib diisi' using errcode = 'check_violation';
  end if;
  if p_assignee is null and p_assignee_unit is null then
    raise exception 'Pilih penanggung jawab (pegawai atau unit)' using errcode = 'check_violation';
  end if;
  if p_due is null then
    raise exception 'Tenggat wajib diisi' using errcode = 'check_violation';
  end if;
  if p_agenda is not null and not exists (
       select 1 from public.meeting_agenda_items where id = p_agenda and meeting_id = p_meeting) then
    raise exception 'Agenda tidak termasuk rapat ini' using errcode = 'check_violation';
  end if;
  if p_assignee is not null and not exists (select 1 from public.profiles where id = p_assignee and is_active) then
    raise exception 'Penanggung jawab tidak aktif' using errcode = 'check_violation';
  end if;
  select * into m from public.meetings where id = p_meeting;

  if p_id is null then
    insert into public.action_items (meeting_id, agenda_item_id, title, detail, assignee_id, assignee_unit_id,
                                     due_date, created_by, updated_by)
    values (p_meeting, p_agenda, btrim(p_title), nullif(btrim(coalesce(p_detail, '')), ''), p_assignee,
            p_assignee_unit, p_due, auth.uid(), auth.uid())
    returning id into v_id;
  else
    if a.status in ('selesai', 'dibatalkan') then
      raise exception 'Tindak lanjut yang sudah selesai atau dibatalkan tidak dapat diubah' using errcode = 'check_violation';
    end if;
    update public.action_items
       set agenda_item_id = p_agenda, title = btrim(p_title), detail = nullif(btrim(coalesce(p_detail, '')), ''),
           assignee_id = p_assignee, assignee_unit_id = p_assignee_unit, due_date = p_due, updated_by = auth.uid()
     where id = p_id;
    v_id := p_id;
  end if;

  if p_assignee is not null and (p_id is null or a.assignee_id is distinct from p_assignee) then
    perform private.notify_user(p_assignee, 'tindak_lanjut_baru', p_meeting,
      'Tindak lanjut untuk Anda: ' || btrim(p_title),
      'Dari rapat ' || m.number || ' (' || m.title || '). Tenggat: ' || to_char(p_due, 'DD-MM-YYYY') || '.',
      '/tindak-lanjut',
      'tl-baru:' || v_id || ':' || p_assignee);
  end if;
  return v_id;
end;
$$;

create or replace function public.update_action_progress(
  p_id       uuid,
  p_status   public.action_status,
  p_progress int,
  p_note     text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.action_items;
  v_progress int;
begin
  select * into a from public.action_items where id = p_id for update;
  if a.id is null or not private.can_update_action(p_id) then
    raise exception 'Anda tidak berwenang memperbarui tindak lanjut ini' using errcode = 'insufficient_privilege';
  end if;
  if a.status in ('selesai', 'dibatalkan') and not private.can_plan_actions(a.meeting_id) then
    raise exception 'Tindak lanjut sudah ditutup' using errcode = 'check_violation';
  end if;
  if p_status = 'dibatalkan' and not private.can_plan_actions(a.meeting_id) then
    raise exception 'Hanya notulis atau penyelenggara yang dapat membatalkan tindak lanjut'
      using errcode = 'insufficient_privilege';
  end if;
  if p_status in ('selesai', 'dibatalkan') and length(btrim(coalesce(p_note, ''))) = 0 then
    raise exception 'Tuliskan catatan hasil atau alasan' using errcode = 'check_violation';
  end if;
  v_progress := case when p_status = 'selesai' then 100
                     when p_status = 'terbuka' then coalesce(p_progress, 0)
                     else least(greatest(coalesce(p_progress, a.progress), 0), 100) end;

  update public.action_items
     set status = p_status,
         progress = v_progress,
         last_note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), last_note),
         completed_at = case when p_status = 'selesai' then coalesce(completed_at, now()) end,
         updated_by = auth.uid()
   where id = p_id;

  insert into public.action_item_updates (action_item_id, status, progress, note, created_by)
  values (p_id, p_status, v_progress, nullif(btrim(coalesce(p_note, '')), ''), auth.uid());
end;
$$;

-- Daftar tindak lanjut yang terlihat oleh pengguna.
create or replace function public.action_list(p_scope text default 'saya', p_status text default null, p_meeting uuid default null)
returns table (
  id uuid, meeting_id uuid, meeting_number text, meeting_title text, agenda_title text,
  title text, detail text, assignee_id uuid, assignee_name text, assignee_unit_name text,
  due_date date, status text, progress int, last_note text, completed_at timestamptz,
  overdue boolean, can_update boolean, can_plan boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.meeting_id, m.number, m.title, ag.title, a.title, a.detail, a.assignee_id,
         p.full_name, u.name, a.due_date, a.status::text, a.progress, a.last_note, a.completed_at,
         a.status in ('terbuka', 'proses') and a.due_date < (now() at time zone 'Asia/Jakarta')::date,
         private.can_update_action(a.id), private.can_plan_actions(a.meeting_id)
    from public.action_items a
    join public.meetings m on m.id = a.meeting_id and m.deleted_at is null
    left join public.meeting_agenda_items ag on ag.id = a.agenda_item_id
    left join public.profiles p on p.id = a.assignee_id
    left join public.units u on u.id = a.assignee_unit_id
   where private.can_view_action(a.id)
     and (p_meeting is null or a.meeting_id = p_meeting)
     and (p_status is null or a.status::text = p_status
          or (p_status = 'aktif' and a.status in ('terbuka', 'proses'))
          or (p_status = 'terlambat' and a.status in ('terbuka', 'proses')
              and a.due_date < (now() at time zone 'Asia/Jakarta')::date))
     and (p_meeting is not null
          or p_scope = 'semua'
          or (p_scope = 'saya' and (a.assignee_id = auth.uid()
                                    or (a.assignee_unit_id is not null and a.assignee_unit_id = private.current_unit_id())))
          or (p_scope = 'rapat_saya' and (m.organizer_id = auth.uid() or m.notulis_id = auth.uid()
                                          or m.chair_id = auth.uid())))
   order by (a.status in ('terbuka', 'proses')) desc, a.due_date, a.created_at
   limit 500
$$;

-- Pengingat harian: H-3 dan terlambat (sekali per minggu per butir).
create or replace function private.enqueue_action_reminders()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Jakarta')::date;
  v_count int := 0;
  r record;
begin
  for r in
    select a.*, m.number, m.title as meeting_title
      from public.action_items a
      join public.meetings m on m.id = a.meeting_id and m.deleted_at is null
     where a.status in ('terbuka', 'proses') and a.assignee_id is not null
       and (a.due_date = v_today + 3 or a.due_date < v_today)
  loop
    if r.due_date < v_today then
      perform private.notify_user(r.assignee_id, 'tindak_lanjut_overdue', r.meeting_id,
        'Tindak lanjut melewati tenggat: ' || r.title,
        'Tenggat ' || to_char(r.due_date, 'DD-MM-YYYY') || ' dari rapat ' || r.number || '. Perbarui progresnya.',
        '/tindak-lanjut',
        'tl-overdue:' || r.id || ':' || to_char(v_today, 'IYYY-IW'));
    else
      perform private.notify_user(r.assignee_id, 'tindak_lanjut_jatuh_tempo', r.meeting_id,
        'Tenggat tindak lanjut 3 hari lagi: ' || r.title,
        'Tenggat ' || to_char(r.due_date, 'DD-MM-YYYY') || ' dari rapat ' || r.number || '.',
        '/tindak-lanjut',
        'tl-h3:' || r.id);
    end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- =====================================================================
-- Modul 7: Arsip, izin akses, pemusnahan
-- =====================================================================
create or replace function public.archive_meeting(p_meeting uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.meetings;
begin
  if not private.can_manage_meeting(p_meeting) then
    raise exception 'Hanya penyelenggara atau Admin Pusat yang dapat mengarsipkan rapat' using errcode = 'insufficient_privilege';
  end if;
  select * into m from public.meetings where id = p_meeting for update;
  if m.status <> 'final' then
    raise exception 'Hanya rapat berstatus final yang dapat diarsipkan' using errcode = 'check_violation';
  end if;
  perform set_config('app.meeting_rpc', 'on', true);
  update public.meetings set status = 'diarsipkan', archived_at = now() where id = p_meeting;
  perform set_config('app.meeting_rpc', 'off', true);
end;
$$;

create or replace function public.archive_list(
  p_year int default null, p_unit uuid default null, p_type text default null, p_q text default null
)
returns table (
  id uuid, number text, title text, type text, security_class text, status text, start_at timestamptz,
  unit_name text, archived_at timestamptz, retain_until date, destroy_eligible_at date,
  can_view_minutes boolean, document_hash text
)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.number, m.title, m.type::text, m.security_class::text, m.status::text, m.start_at,
         u.name, m.archived_at, m.retain_until, m.destroy_eligible_at,
         private.can_view_minutes(m.id),
         case when private.can_view_minutes(m.id) then (
           select a.document_hash from public.minutes_approvals a
            where a.meeting_id = m.id and a.decision = 'disahkan' order by a.decided_at desc limit 1) end
    from public.meetings m
    join public.units u on u.id = m.unit_id
   where m.deleted_at is null
     and m.status in ('final', 'diarsipkan')
     and private.can_view_meeting(m.id)
     and (p_year is null or extract(year from m.start_at at time zone 'Asia/Jakarta') = p_year)
     and (p_unit is null or u.id = p_unit or p_unit = any (u.path))
     and (p_type is null or m.type::text = p_type)
     and (p_q is null or m.title ilike '%' || p_q || '%' or m.number ilike '%' || p_q || '%')
   order by m.start_at desc
   limit 500
$$;

-- Admin Pusat memutuskan permintaan izin akses.
create or replace function public.decide_access(p_id uuid, p_approve boolean, p_note text default null, p_days int default 30)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  ap public.access_permissions;
  m public.meetings;
begin
  if not private.is_admin() then
    raise exception 'Hanya Admin Pusat (dengan MFA) yang dapat memutuskan izin akses' using errcode = 'insufficient_privilege';
  end if;
  select * into ap from public.access_permissions where id = p_id for update;
  if ap.id is null or ap.status <> 'diminta' then
    raise exception 'Permintaan tidak ditemukan atau sudah diputuskan' using errcode = 'check_violation';
  end if;
  if not p_approve and length(btrim(coalesce(p_note, ''))) = 0 then
    raise exception 'Tuliskan alasan penolakan' using errcode = 'check_violation';
  end if;
  update public.access_permissions
     set status = case when p_approve then 'disetujui' else 'ditolak' end,
         decided_by = auth.uid(), decided_at = now(),
         decision_note = nullif(btrim(coalesce(p_note, '')), ''),
         valid_until = case when p_approve and coalesce(p_days, 0) > 0 then now() + make_interval(days => p_days) end
   where id = p_id;
  perform audit.write(case when p_approve then 'grant' else 'reject' end, 'access_permission', p_id::text,
                      ap.meeting_id, null,
                      jsonb_build_object('scope', ap.scope, 'grantee', ap.grantee_user_id, 'hari', p_days));
  select * into m from public.meetings where id = ap.meeting_id;
  perform private.notify_user(ap.grantee_user_id, 'izin_akses', ap.meeting_id,
    case when p_approve then 'Izin akses disetujui' else 'Izin akses ditolak' end
      || coalesce(': ' || m.title, ''),
    case when p_approve then 'Anda dapat membuka dokumen rapat ini'
           || case when coalesce(p_days, 0) > 0 then ' selama ' || p_days || ' hari.' else '.' end
         else 'Alasan: ' || btrim(p_note) end,
    case when ap.meeting_id is not null then '/rapat/' || ap.meeting_id || '/notulen' end,
    'izin:' || p_id);
end;
$$;

create or replace function public.revoke_access(p_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Hanya Admin Pusat yang dapat mencabut izin' using errcode = 'insufficient_privilege';
  end if;
  update public.access_permissions
     set status = 'dicabut', decision_note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), decision_note),
         decided_by = auth.uid(), decided_at = now()
   where id = p_id and status = 'disetujui';
  if not found then
    raise exception 'Izin tidak aktif' using errcode = 'check_violation';
  end if;
  perform audit.write('revoke', 'access_permission', p_id::text, null, null, jsonb_build_object('catatan', p_note));
end;
$$;

create or replace function public.access_requests(p_status text default 'diminta')
returns table (
  id uuid, meeting_id uuid, meeting_number text, meeting_title text, security_class text,
  scope text, status text, reason text, requester_name text, requester_unit text,
  created_at timestamptz, decided_at timestamptz, decision_note text, valid_until timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select ap.id, ap.meeting_id, m.number, m.title, m.security_class::text, ap.scope, ap.status, ap.reason,
         p.full_name, u.name, ap.created_at, ap.decided_at, ap.decision_note, ap.valid_until
    from public.access_permissions ap
    left join public.meetings m on m.id = ap.meeting_id
    left join public.profiles p on p.id = ap.requested_by
    left join public.units u on u.id = p.unit_id
   where private.is_admin()
     and (p_status is null or ap.status = p_status)
   order by ap.created_at desc
   limit 300
$$;

-- Usulan pemusnahan arsip.
create table public.destruction_requests (
  id             uuid primary key default gen_random_uuid(),
  meeting_id     uuid not null references public.meetings (id) on delete restrict,
  reason         text not null,
  status         text not null default 'diminta',
  requested_by   uuid not null references public.profiles (id) on delete restrict,
  requested_at   timestamptz not null default now(),
  decided_by     uuid references public.profiles (id) on delete restrict,
  decided_at     timestamptz,
  decision_note  text,
  constraint destruction_requests_status check (status in ('diminta', 'disetujui', 'ditolak')),
  constraint destruction_requests_reason check (length(btrim(reason)) > 0),
  constraint destruction_requests_two_people check (decided_by is null or decided_by <> requested_by)
);
create unique index destruction_requests_open_key on public.destruction_requests (meeting_id)
  where status in ('diminta', 'disetujui');
create trigger destruction_requests_audit
  after insert or update or delete on public.destruction_requests
  for each row execute function audit.tg_row_change();

alter table public.destruction_requests enable row level security;
revoke all on public.destruction_requests from anon;
revoke insert, update, delete, truncate on public.destruction_requests from authenticated;
create policy destruction_requests_select on public.destruction_requests
  for select to authenticated using (private.is_admin() or private.is_simrs());

create or replace function public.request_destruction(p_meeting uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.meetings;
  v_id uuid;
begin
  if not (private.is_admin() or private.is_simrs()) then
    raise exception 'Hanya SIMRS atau Admin Pusat (dengan MFA) yang dapat mengusulkan pemusnahan'
      using errcode = 'insufficient_privilege';
  end if;
  select * into m from public.meetings where id = p_meeting and deleted_at is null;
  if m.id is null or m.status <> 'diarsipkan' then
    raise exception 'Hanya rapat yang sudah diarsipkan yang dapat diusulkan untuk dimusnahkan' using errcode = 'check_violation';
  end if;
  if m.destroy_eligible_at is null or m.destroy_eligible_at > (now() at time zone 'Asia/Jakarta')::date then
    raise exception 'Masa retensi belum berakhir (boleh dimusnahkan mulai %)',
      coalesce(to_char(m.destroy_eligible_at, 'DD-MM-YYYY'), '-') using errcode = 'check_violation';
  end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'Alasan wajib diisi' using errcode = 'check_violation';
  end if;
  insert into public.destruction_requests (meeting_id, reason, requested_by)
  values (p_meeting, btrim(p_reason), auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

-- Persetujuan oleh Admin Pusat yang berbeda dari pengusul: rapat dihapus lunak
-- (tidak tampil bagi siapa pun selain Admin Pusat); penghapusan permanen menyusul.
create or replace function public.decide_destruction(p_id uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.destruction_requests;
begin
  if not private.is_admin() then
    raise exception 'Hanya Admin Pusat (dengan MFA) yang dapat menyetujui pemusnahan' using errcode = 'insufficient_privilege';
  end if;
  select * into d from public.destruction_requests where id = p_id for update;
  if d.id is null or d.status <> 'diminta' then
    raise exception 'Usulan tidak ditemukan atau sudah diputuskan' using errcode = 'check_violation';
  end if;
  if d.requested_by = auth.uid() then
    raise exception 'Usulan harus disetujui Admin Pusat lain, bukan pengusul' using errcode = 'insufficient_privilege';
  end if;
  if not p_approve and length(btrim(coalesce(p_note, ''))) = 0 then
    raise exception 'Tuliskan alasan penolakan' using errcode = 'check_violation';
  end if;
  update public.destruction_requests
     set status = case when p_approve then 'disetujui' else 'ditolak' end,
         decided_by = auth.uid(), decided_at = now(), decision_note = nullif(btrim(coalesce(p_note, '')), '')
   where id = p_id;
  if p_approve then
    perform set_config('app.meeting_rpc', 'on', true);
    update public.meetings set deleted_at = now() where id = d.meeting_id;
    perform set_config('app.meeting_rpc', 'off', true);
    update public.attachments set deleted_at = now(), deleted_by = auth.uid()
     where meeting_id = d.meeting_id and deleted_at is null;
    perform audit.write('destroy', 'meeting', d.meeting_id::text, d.meeting_id, null,
                        jsonb_build_object('tahap', 'hapus_lunak', 'usulan', p_id));
  end if;
end;
$$;

create or replace function public.destruction_list()
returns table (
  id uuid, meeting_id uuid, meeting_number text, meeting_title text, destroy_eligible_at date,
  reason text, status text, requested_by_name text, requested_at timestamptz,
  decided_by_name text, decided_at timestamptz, decision_note text, can_decide boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, d.meeting_id, m.number, m.title, m.destroy_eligible_at, d.reason, d.status,
         rp.full_name, d.requested_at, dp.full_name, d.decided_at, d.decision_note,
         d.status = 'diminta' and private.is_admin() and d.requested_by <> auth.uid()
    from public.destruction_requests d
    join public.meetings m on m.id = d.meeting_id
    left join public.profiles rp on rp.id = d.requested_by
    left join public.profiles dp on dp.id = d.decided_by
   where private.is_admin() or private.is_simrs()
   order by d.requested_at desc
   limit 300
$$;

-- Rapat yang sudah melewati masa retensi (kandidat pemusnahan).
create or replace function public.destruction_candidates()
returns table (id uuid, number text, title text, start_at timestamptz, destroy_eligible_at date)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.number, m.title, m.start_at, m.destroy_eligible_at
    from public.meetings m
   where (private.is_admin() or private.is_simrs())
     and m.deleted_at is null and m.status = 'diarsipkan'
     and m.destroy_eligible_at <= (now() at time zone 'Asia/Jakarta')::date
     and not exists (select 1 from public.destruction_requests d
                      where d.meeting_id = m.id and d.status in ('diminta', 'disetujui'))
   order by m.destroy_eligible_at
   limit 300
$$;

-- =====================================================================
-- Modul 8: Laporan
-- =====================================================================
create or replace function public.report_summary(p_from date, p_to date, p_unit uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Jakarta')::date;
  v jsonb;
begin
  if not private.is_active_user() then
    return null;
  end if;
  with ms as (
    select m.*, u.name as unit_name
      from public.meetings m
      join public.units u on u.id = m.unit_id
     where m.deleted_at is null
       and (m.start_at at time zone 'Asia/Jakarta')::date between p_from and p_to
       and (p_unit is null or u.id = p_unit or p_unit = any (u.path))
       and private.can_view_meeting(m.id)
  ),
  held as (
    select * from ms where status in ('berlangsung', 'notulensi', 'menunggu_pengesahan', 'final', 'diarsipkan')
  ),
  appr as (
    select a.meeting_id, min(a.decided_at) as approved_at
      from public.minutes_approvals a
     where a.decision = 'disahkan' and a.meeting_id in (select id from held)
     group by a.meeting_id
  ),
  acts as (
    select a.* from public.action_items a where a.meeting_id in (select id from held)
  )
  select jsonb_build_object(
    'total', (select count(*) from ms where status not in ('draf')),
    'dibatalkan', (select count(*) from ms where status = 'dibatalkan'),
    'ditunda', (select count(*) from ms where status = 'ditunda'),
    'terjadwal', (select count(*) from ms where status = 'terjadwal'),
    'terlaksana', (select count(*) from held),
    'final', (select count(*) from held where status in ('final', 'diarsipkan')),
    'menunggu_pengesahan', (select count(*) from held where status = 'menunggu_pengesahan'),
    'notulensi', (select count(*) from held where status in ('berlangsung', 'notulensi')),
    'rata_hari_pengesahan', (select round(avg(extract(epoch from (ap.approved_at - h.end_at)) / 86400)::numeric, 1)
                               from held h join appr ap on ap.meeting_id = h.id),
    'tindak_lanjut', jsonb_build_object(
      'total', (select count(*) from acts where status <> 'dibatalkan'),
      'selesai', (select count(*) from acts where status = 'selesai'),
      'tepat_waktu', (select count(*) from acts where status = 'selesai'
                                                and (completed_at at time zone 'Asia/Jakarta')::date <= due_date),
      'aktif', (select count(*) from acts where status in ('terbuka', 'proses')),
      'terlambat', (select count(*) from acts where status in ('terbuka', 'proses') and due_date < v_today)
    ),
    'per_unit', coalesce((
      select jsonb_agg(r order by r ->> 'unit')
        from (select jsonb_build_object(
                       'unit', h.unit_name,
                       'terlaksana', count(*),
                       'final', count(*) filter (where h.status in ('final', 'diarsipkan')),
                       'tl_aktif', (select count(*) from acts a join held h2 on h2.id = a.meeting_id
                                     where h2.unit_id = h.unit_id and a.status in ('terbuka', 'proses')),
                       'tl_terlambat', (select count(*) from acts a join held h2 on h2.id = a.meeting_id
                                         where h2.unit_id = h.unit_id and a.status in ('terbuka', 'proses')
                                           and a.due_date < v_today)) as r
                from held h group by h.unit_id, h.unit_name) s), '[]'::jsonb),
    'belum_final', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', h.id, 'number', h.number, 'title', h.title, 'start_at', h.start_at,
               'unit', h.unit_name, 'status', h.status,
               'hari', (v_today - (h.end_at at time zone 'Asia/Jakarta')::date)) order by h.start_at)
        from held h where h.status not in ('final', 'diarsipkan')), '[]'::jsonb)
  ) into v;
  return v;
end;
$$;

-- Dicatat saat laporan diekspor (CSV).
create or replace function public.log_report_export(p_from date, p_to date, p_unit uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_active_user() then
    raise exception 'Sesi tidak valid' using errcode = 'insufficient_privilege';
  end if;
  perform audit.write('export', 'laporan', null, null, null,
                      jsonb_build_object('dari', p_from, 'sampai', p_to, 'unit', p_unit));
end;
$$;

-- =====================================================================
-- Hak eksekusi dan jadwal
-- =====================================================================
grant execute on all functions in schema private to authenticated, service_role;
revoke execute on all functions in schema private from anon;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.approve_minutes(uuid, text)', 'public.return_minutes(uuid, text)', 'public.approval_inbox()',
    'public.final_document(uuid, text)', 'public.verify_document(text)',
    'public.save_action_item(uuid, uuid, text, text, uuid, uuid, uuid, date)',
    'public.update_action_progress(uuid, public.action_status, int, text)',
    'public.action_list(text, text, uuid)',
    'public.archive_meeting(uuid)', 'public.archive_list(int, uuid, text, text)',
    'public.decide_access(uuid, boolean, text, int)', 'public.revoke_access(uuid, text)',
    'public.access_requests(text)',
    'public.request_destruction(uuid, text)', 'public.decide_destruction(uuid, boolean, text)',
    'public.destruction_list()', 'public.destruction_candidates()',
    'public.report_summary(date, date, uuid)', 'public.log_report_export(date, date, uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

-- Pengingat tindak lanjut harian 07.00 WIB bila pg_cron tersedia.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('pengingat-tindak-lanjut-harian', '0 0 * * *', 'select private.enqueue_action_reminders()');
  end if;
end;
$$;
