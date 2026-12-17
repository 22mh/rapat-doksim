-- =====================================================================
-- Pendaftaran akun mandiri
--   * Pegawai mengisi formulir "Daftar akun" dari halaman masuk (tanpa login).
--   * Formulir hanya membuat PERMOHONAN, bukan akun. Pendaftaran Supabase Auth
--     tetap dimatikan (enable_signup = false).
--   * Admin Pusat (MFA) menyetujui dengan memilih unit dan peran; akun lalu
--     dibuat lewat undangan email, sehingga pemohon membuktikan kepemilikan email
--     saat mengatur kata sandi. Penolakan wajib diberi alasan.
--   * Setiap permohonan dan keputusan dicatat di audit log.
-- =====================================================================

alter table public.notifications drop constraint notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type in (
  'undangan', 'perubahan_jadwal', 'pembatalan', 'penundaan', 'pengingat_rapat', 'link_absensi',
  'pengesahan_notulen', 'pengecualian_foto',
  'notulen_belum_final', 'tindak_lanjut_jatuh_tempo', 'tindak_lanjut_overdue', 'umum',
  'notulen_disahkan', 'notulen_dikembalikan', 'tindak_lanjut_baru', 'izin_akses', 'pemusnahan',
  'akun_baru'
));

create table public.account_requests (
  id             uuid primary key default gen_random_uuid(),
  email          text not null,
  full_name      text not null,
  nip            text,
  jabatan        text,
  phone          text,
  unit_id        uuid references public.units (id) on delete restrict,
  note           text,
  status         text not null default 'menunggu',
  decided_by     uuid references public.profiles (id) on delete restrict,
  decided_at     timestamptz,
  decision_note  text,
  user_id        uuid references public.profiles (id) on delete restrict,
  created_at     timestamptz not null default now(),
  constraint account_requests_status_check check (status in ('menunggu', 'disetujui', 'ditolak')),
  constraint account_requests_email_format check (email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  constraint account_requests_name_not_blank check (length(btrim(full_name)) > 0),
  constraint account_requests_lengths check (
    length(email) <= 254 and length(full_name) <= 120 and coalesce(length(nip), 0) <= 40
    and coalesce(length(jabatan), 0) <= 120 and coalesce(length(phone), 0) <= 30
    and coalesce(length(note), 0) <= 500 and coalesce(length(decision_note), 0) <= 500
  )
);

create unique index account_requests_pending_email on public.account_requests (lower(email))
  where status = 'menunggu';
create index account_requests_status_idx on public.account_requests (status, created_at desc);

alter table public.account_requests enable row level security;

-- Hanya Admin Pusat yang membaca; semua perubahan lewat RPC.
create policy account_requests_admin_read on public.account_requests
  for select to authenticated using (private.is_admin());

revoke all on public.account_requests from anon;
grant select on public.account_requests to authenticated;

-- Daftar unit aktif untuk formulir pendaftaran (tanpa login).
create or replace function public.registration_units()
returns table (id uuid, parent_id uuid, level public.unit_level, code text, name text, path uuid[], is_active boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, u.parent_id, u.level, u.code, u.name, u.path, u.is_active
    from public.units u
   where u.is_active
$$;

-- Mengajukan permohonan akun. Jawaban selalu sama, baik email sudah terdaftar,
-- sudah punya permohonan menunggu, maupun baru, agar tidak membocorkan akun.
create or replace function public.request_account(
  p_email     text,
  p_full_name text,
  p_nip       text default null,
  p_jabatan   text default null,
  p_phone     text default null,
  p_unit_id   uuid default null,
  p_note      text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_name  text := btrim(coalesce(p_full_name, ''));
  v_id    uuid;
  v_admin uuid;
begin
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or length(v_email) > 254 then
    raise exception 'Email tidak valid' using errcode = '22023';
  end if;
  if v_name = '' or length(v_name) > 120 then
    raise exception 'Nama lengkap wajib diisi' using errcode = '22023';
  end if;
  if p_unit_id is null or not exists (select 1 from public.units where id = p_unit_id and is_active) then
    raise exception 'Pilih unit kerja' using errcode = '22023';
  end if;

  -- Rem sederhana terhadap spam dari formulir publik.
  if (select count(*) from public.account_requests where created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Terlalu banyak permohonan. Coba lagi nanti.' using errcode = '54000';
  end if;

  if exists (select 1 from public.profiles where lower(email) = v_email)
     or exists (select 1 from public.account_requests where lower(email) = v_email and status = 'menunggu') then
    return;
  end if;

  insert into public.account_requests (email, full_name, nip, jabatan, phone, unit_id, note)
  values (
    v_email, v_name,
    nullif(left(btrim(coalesce(p_nip, '')), 40), ''),
    nullif(left(btrim(coalesce(p_jabatan, '')), 120), ''),
    nullif(left(btrim(coalesce(p_phone, '')), 30), ''),
    p_unit_id,
    nullif(left(btrim(coalesce(p_note, '')), 500), '')
  )
  returning id into v_id;

  perform audit.write('create', 'account_request', v_id::text, null, null,
    jsonb_build_object('email', v_email, 'full_name', v_name, 'unit_id', p_unit_id));

  for v_admin in
    select distinct ur.user_id
      from public.user_roles ur
     where ur.role_code = 'admin_pusat'
       and ur.valid_from <= now()
       and (ur.valid_to is null or ur.valid_to > now())
  loop
    perform private.notify_user(
      v_admin, 'akun_baru', null,
      'Permohonan akun baru',
      v_name || ' (' || v_email || ') mendaftar dan menunggu persetujuan.',
      '/admin/pengguna',
      'akun_baru:' || v_id
    );
  end loop;
end;
$$;

-- Keputusan Admin Pusat. Saat menyetujui, aplikasi lebih dulu membuat akun lewat
-- undangan (Edge Function admin-users) lalu mengirim id akun baru ke sini.
create or replace function public.decide_account_request(
  p_id      uuid,
  p_approve boolean,
  p_note    text default null,
  p_user_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.account_requests;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not private.is_admin() then
    raise exception 'Hanya Admin Pusat dengan verifikasi dua langkah' using errcode = '42501';
  end if;

  select * into r from public.account_requests where id = p_id for update;
  if not found then
    raise exception 'Permohonan tidak ditemukan' using errcode = 'P0002';
  end if;
  if r.status <> 'menunggu' then
    raise exception 'Permohonan sudah diputuskan' using errcode = '22023';
  end if;

  if p_approve then
    if p_user_id is null or not exists (
      select 1 from public.profiles where id = p_user_id and lower(email) = lower(r.email)
    ) then
      raise exception 'Akun untuk email ini belum dibuat' using errcode = '22023';
    end if;
  elsif v_note is null then
    raise exception 'Alasan penolakan wajib diisi' using errcode = '22023';
  end if;

  update public.account_requests
     set status = case when p_approve then 'disetujui' else 'ditolak' end,
         decided_by = auth.uid(),
         decided_at = now(),
         decision_note = left(v_note, 500),
         user_id = case when p_approve then p_user_id end
   where id = p_id;

  perform audit.write(case when p_approve then 'approve' else 'reject' end,
    'account_request', p_id::text, null,
    jsonb_build_object('status', r.status),
    jsonb_build_object('status', case when p_approve then 'disetujui' else 'ditolak' end,
                       'user_id', p_user_id, 'note', v_note));
end;
$$;

revoke execute on function public.registration_units() from public;
grant execute on function public.registration_units() to anon, authenticated;
revoke execute on function public.request_account(text, text, text, text, text, uuid, text) from public;
grant execute on function public.request_account(text, text, text, text, text, uuid, text) to anon, authenticated;
revoke execute on function public.decide_account_request(uuid, boolean, text, uuid) from public, anon;
grant execute on function public.decide_account_request(uuid, boolean, text, uuid) to authenticated;
