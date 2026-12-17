-- Tes pendaftaran akun mandiri: permohonan publik, keputusan Admin Pusat, audit.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(16);

insert into public.units (id, level, code, name, is_active) values
  ('60000000-0000-0000-0000-0000000000a1', 'instalasi', 'T6-IGD', 'IGD Uji 6', true),
  ('60000000-0000-0000-0000-0000000000a2', 'instalasi', 'T6-OFF', 'Unit Nonaktif 6', false);

insert into auth.users (id, email, raw_user_meta_data) values
  ('f0000000-0000-0000-0000-000000000001', 'adm6@uji.test', '{"full_name":"Admin 6"}'),
  ('f0000000-0000-0000-0000-000000000002', 'ada6@uji.test', '{"full_name":"Sudah Ada 6"}');
insert into public.user_roles (user_id, role_code, unit_id) values
  ('f0000000-0000-0000-0000-000000000001', 'admin_pusat', null);

create or replace function pg_temp.act_as(p_uid text, p_aal text default 'aal1') returns void
language sql as $$
  select set_config('request.jwt.claims',
    jsonb_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
$$;

-- ---------------------------------------------------------------- publik (anon)
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select ok(exists (select 1 from public.registration_units() where code = 'T6-IGD'), 'tamu melihat unit aktif');
select ok(not exists (select 1 from public.registration_units() where code = 'T6-OFF'), 'unit nonaktif disembunyikan');
select lives_ok($$ select public.request_account('Baru6@Uji.test', 'Pegawai Baru 6', '1987', 'Perawat', '0812',
  '60000000-0000-0000-0000-0000000000a1', 'Mohon akses') $$, 'tamu dapat mengajukan permohonan');
select lives_ok($$ select public.request_account('baru6@uji.test', 'Pegawai Baru 6', null, null, null,
  '60000000-0000-0000-0000-0000000000a1') $$, 'permohonan ganda tidak error (tidak membocorkan)');
select lives_ok($$ select public.request_account('ada6@uji.test', 'Sudah Ada', null, null, null,
  '60000000-0000-0000-0000-0000000000a1') $$, 'email terdaftar tidak error (tidak membocorkan)');
select throws_ok($$ select public.request_account('bukan-email', 'X', null, null, null,
  '60000000-0000-0000-0000-0000000000a1') $$, '22023', null, 'email tidak valid ditolak');
select throws_ok($$ select public.request_account('x6@uji.test', 'X', null, null, null,
  '60000000-0000-0000-0000-0000000000a2') $$, '22023', null, 'unit nonaktif ditolak');
select throws_ok($$ select * from public.account_requests $$, '42501', null, 'tamu tidak dapat membaca permohonan');
reset role;

select is((select count(*)::int from public.account_requests where lower(email) in ('baru6@uji.test', 'ada6@uji.test')), 1,
  'hanya satu permohonan tersimpan');
select is((select count(*)::int from public.notifications
            where user_id = 'f0000000-0000-0000-0000-000000000001' and type = 'akun_baru'), 2,
  'Admin Pusat diberi notifikasi in-app dan email');

-- ---------------------------------------------------------------- keputusan
set local role authenticated;
select pg_temp.act_as('f0000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.account_requests), 0, 'pengguna biasa tidak melihat permohonan');
select pg_temp.act_as('f0000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.account_requests), 0, 'Admin tanpa MFA tidak melihat permohonan');
select pg_temp.act_as('f0000000-0000-0000-0000-000000000001', 'aal2');
select throws_ok($$ select public.decide_account_request((select id from public.account_requests where email = 'baru6@uji.test'), false, ' ') $$,
  '22023', null, 'penolakan wajib beralasan');
select throws_ok($$ select public.decide_account_request((select id from public.account_requests where email = 'baru6@uji.test'), true, null,
  'f0000000-0000-0000-0000-000000000002') $$, '22023', null, 'persetujuan harus memakai akun dengan email yang sama');
reset role;
insert into auth.users (id, email, raw_user_meta_data) values
  ('f0000000-0000-0000-0000-000000000003', 'baru6@uji.test', '{"full_name":"Pegawai Baru 6"}');
set local role authenticated;
select pg_temp.act_as('f0000000-0000-0000-0000-000000000001', 'aal2');
select lives_ok($$ select public.decide_account_request((select id from public.account_requests where email = 'baru6@uji.test'), true, null,
  'f0000000-0000-0000-0000-000000000003') $$, 'Admin Pusat menyetujui setelah akun dibuat');
reset role;
select is((select count(*)::int from audit.audit_logs where entity_type = 'account_request' and action in ('create', 'approve')), 2,
  'permohonan dan persetujuan tercatat di audit log');

select * from finish();
rollback;
