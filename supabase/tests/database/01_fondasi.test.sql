-- Tes modul 1: hierarki unit, RLS organisasi, MFA admin, audit log.
-- Jalankan: `supabase test db` (atau scripts/test-db-local.sh tanpa Docker).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(26);

-- ---------------------------------------------------------------- data uji
insert into public.units (id, level, code, name) values
  ('00000000-0000-0000-0000-0000000000d1', 'direksi', 'TST-DIR', 'Direksi');
insert into public.units (id, parent_id, level, code, name) values
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000d1', 'bagian_bidang', 'TST-YANMED', 'Bidang Pelayanan Medik'),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000d1', 'bagian_bidang', 'TST-UMUM', 'Bagian Umum');
insert into public.units (id, parent_id, level, code, name) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', 'instalasi', 'TST-IGD', 'Instalasi Gawat Darurat');

insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'admin@rs.test',  '{"full_name":"Admin Pusat","unit_id":"00000000-0000-0000-0000-0000000000d1"}'),
  ('22222222-2222-2222-2222-222222222222', 'igd@rs.test',    '{"full_name":"Staf IGD","unit_id":"00000000-0000-0000-0000-0000000000a1"}'),
  ('33333333-3333-3333-3333-333333333333', 'yanmed@rs.test', '{"full_name":"Kabid Yanmed","unit_id":"00000000-0000-0000-0000-0000000000b1"}'),
  ('44444444-4444-4444-4444-444444444444', 'nonaktif@rs.test', '{"full_name":"Mantan Pegawai","unit_id":"00000000-0000-0000-0000-0000000000a1"}');

update public.profiles set is_active = false where id = '44444444-4444-4444-4444-444444444444';

insert into public.user_roles (user_id, role_code, granted_by) values
  ('11111111-1111-1111-1111-111111111111', 'admin_pusat', '11111111-1111-1111-1111-111111111111');

-- ---------------------------------------------------------------- hierarki
select is(
  (select path from public.units where code = 'TST-IGD'),
  array['00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1']::uuid[],
  'path unit berisi seluruh leluhur'
);

select throws_ok(
  $$ update public.units set parent_id = '00000000-0000-0000-0000-0000000000a1' where code = 'TST-YANMED' $$,
  '23514', null,
  'hierarki melingkar ditolak'
);

update public.units set parent_id = '00000000-0000-0000-0000-0000000000b2' where code = 'TST-YANMED';
select is(
  (select path from public.units where code = 'TST-IGD'),
  array['00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1']::uuid[],
  'memindah unit memperbarui path turunannya'
);
update public.units set parent_id = '00000000-0000-0000-0000-0000000000d1' where code = 'TST-YANMED';

select is(
  (select full_name from public.profiles where id = '22222222-2222-2222-2222-222222222222'),
  'Staf IGD',
  'profil dibuat otomatis dari akun Auth'
);

select throws_ok(
  $$ insert into public.user_roles (user_id, role_code, unit_id) values
     ('22222222-2222-2222-2222-222222222222', 'admin_pusat', '00000000-0000-0000-0000-0000000000a1') $$,
  '23514', null,
  'admin_pusat tidak boleh dibatasi unit'
);

-- ---------------------------------------------------------------- anon
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ select * from public.units $$, '42501', null, 'anon tidak dapat membaca units');
select throws_ok($$ select * from public.profiles $$, '42501', null, 'anon tidak dapat membaca profiles');
reset role;

-- ---------------------------------------------------------------- pengguna biasa
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated","aal":"aal1"}', true);

select is((select count(*)::int from public.units where code like 'TST-%'), 4, 'pengguna aktif dapat membaca daftar unit');
select is((select count(*)::int from public.user_roles), 0, 'pengguna biasa tidak melihat peran orang lain');
select throws_ok(
  $$ insert into public.user_roles (user_id, role_code, granted_by) values
     ('22222222-2222-2222-2222-222222222222', 'admin_pusat', '22222222-2222-2222-2222-222222222222') $$,
  '42501', null,
  'pengguna biasa tidak dapat memberi dirinya peran'
);
select throws_ok(
  $$ insert into public.units (level, code, name) values ('unit_kerja', 'X1', 'Unit Liar') $$,
  '42501', null,
  'pengguna biasa tidak dapat membuat unit'
);
update public.profiles set full_name = 'Diubah' where id = '33333333-3333-3333-3333-333333333333';
select is(
  (select full_name from public.profiles where id = '33333333-3333-3333-3333-333333333333'),
  'Kabid Yanmed',
  'pengguna biasa tidak dapat mengubah profil orang lain'
);
select is((select count(*)::int from audit.audit_logs), 0, 'pengguna biasa tidak dapat membaca audit log');
select throws_ok(
  $$ select public.write_audit('view', 'x', 'y') $$,
  '42501', null,
  'pengguna biasa tidak dapat menulis audit secara langsung'
);
select ok(not private.unit_in_scope('00000000-0000-0000-0000-0000000000b1'), 'staf IGD tidak mencakup unit induknya');
reset role;

-- ---------------------------------------------------------------- unit induk
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated","aal":"aal1"}', true);
select ok(private.unit_in_scope('00000000-0000-0000-0000-0000000000a1'), 'Bidang Yanmed mencakup IGD di bawahnya');
select ok(not private.unit_in_scope('00000000-0000-0000-0000-0000000000b2'), 'Bidang Yanmed tidak mencakup unit saudara');
reset role;

-- ---------------------------------------------------------------- pengguna nonaktif
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated","aal":"aal1"}', true);
select is((select count(*)::int from public.units), 0, 'pengguna nonaktif tidak dapat membaca data');
reset role;

-- ---------------------------------------------------------------- admin tanpa MFA
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","aal":"aal1"}', true);
select throws_ok(
  $$ insert into public.user_roles (user_id, role_code, granted_by) values
     ('22222222-2222-2222-2222-222222222222', 'notulis', '11111111-1111-1111-1111-111111111111') $$,
  '42501', null,
  'admin tanpa sesi MFA (aal1) ditolak'
);
select is((public.my_access() ->> 'mfa_required')::boolean, true, 'my_access menandai MFA wajib untuk admin');
reset role;

-- ---------------------------------------------------------------- admin dengan MFA
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","aal":"aal2"}', true);
select lives_ok(
  $$ insert into public.user_roles (user_id, role_code, unit_id, granted_by) values
     ('22222222-2222-2222-2222-222222222222', 'notulis', '00000000-0000-0000-0000-0000000000a1', '11111111-1111-1111-1111-111111111111') $$,
  'admin dengan MFA dapat memberi peran'
);
select ok((select count(*) from public.audit_log_view where entity_type = 'user_roles' and action = 'create') >= 2,
  'pemberian peran tercatat di audit log');
select is((select first_broken_id from public.verify_audit_chain()), null::bigint, 'rantai hash audit utuh');
reset role;

-- ---------------------------------------------------------------- immutabilitas audit
select throws_ok($$ update audit.audit_logs set action = 'view' $$, '42501', null, 'audit log tidak dapat diubah');
select throws_ok($$ delete from audit.audit_logs $$, '42501', null, 'audit log tidak dapat dihapus');

-- Simulasi manipulasi langsung oleh superuser: rantai harus mendeteksinya.
alter table audit.audit_logs disable trigger audit_logs_no_update;
update audit.audit_logs set new_data = '{"palsu":true}' where id = (select min(id) + 1 from audit.audit_logs);
alter table audit.audit_logs enable trigger audit_logs_no_update;
select isnt((select first_broken_id from audit.verify_chain()), null::bigint, 'manipulasi audit log terdeteksi oleh rantai hash');

select * from finish();
rollback;
