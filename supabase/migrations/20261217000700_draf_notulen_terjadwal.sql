-- =====================================================================
-- Draf notulen dapat disiapkan sejak rapat terjadwal
--   Notulis/penyelenggara boleh mengisi draf (pembukaan, agenda, pembahasan)
--   sebelum rapat dimulai. Pengajuan tetap hanya setelah absensi ditutup
--   (status notulensi), jadi notulen tidak dapat disahkan sebelum rapat terlaksana.
-- =====================================================================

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
                and m.status in ('terjadwal', 'berlangsung', 'notulensi')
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
  if m.status not in ('terjadwal', 'berlangsung', 'notulensi') then
    raise exception 'Notulen hanya dapat ditulis untuk rapat terjadwal, berlangsung, atau tahap notulensi'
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
