-- Tes modul 5–8: pengesahan, tindak lanjut, arsip, izin akses, pemusnahan, laporan.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(32);

-- ---------------------------------------------------------------- data uji
insert into public.units (id, level, code, name) values
  ('50000000-0000-0000-0000-0000000000d1', 'direksi', 'T5-DIR', 'Direksi Uji 5');
insert into public.units (id, parent_id, level, code, name) values
  ('50000000-0000-0000-0000-0000000000a1', '50000000-0000-0000-0000-0000000000d1', 'instalasi', 'T5-IGD', 'IGD Uji 5'),
  ('50000000-0000-0000-0000-0000000000a2', '50000000-0000-0000-0000-0000000000d1', 'instalasi', 'T5-LAB', 'Lab Uji 5');

insert into auth.users (id, email, raw_user_meta_data) values
  ('e0000000-0000-0000-0000-000000000001', 'org5@uji.test',  '{"full_name":"Penyelenggara 5","unit_id":"50000000-0000-0000-0000-0000000000a1"}'),
  ('e0000000-0000-0000-0000-000000000002', 'not5@uji.test',  '{"full_name":"Notulis 5","unit_id":"50000000-0000-0000-0000-0000000000a1"}'),
  ('e0000000-0000-0000-0000-000000000003', 'pim5@uji.test',  '{"full_name":"Pimpinan 5","unit_id":"50000000-0000-0000-0000-0000000000a1"}'),
  ('e0000000-0000-0000-0000-000000000004', 'pj5@uji.test',   '{"full_name":"PJ Lab 5","unit_id":"50000000-0000-0000-0000-0000000000a2"}'),
  ('e0000000-0000-0000-0000-000000000005', 'luar5@uji.test', '{"full_name":"Orang Luar 5","unit_id":"50000000-0000-0000-0000-0000000000a2"}'),
  ('e0000000-0000-0000-0000-000000000008', 'adm5@uji.test',  '{"full_name":"Admin 5"}'),
  ('e0000000-0000-0000-0000-000000000009', 'adm5b@uji.test', '{"full_name":"Admin 5b"}'),
  ('e0000000-0000-0000-0000-00000000000a', 'simrs5@uji.test','{"full_name":"SIMRS 5"}');

insert into public.user_roles (user_id, role_code, unit_id) values
  ('e0000000-0000-0000-0000-000000000001', 'penyelenggara', '50000000-0000-0000-0000-0000000000a1'),
  ('e0000000-0000-0000-0000-000000000008', 'admin_pusat', null),
  ('e0000000-0000-0000-0000-000000000009', 'admin_pusat', null),
  ('e0000000-0000-0000-0000-00000000000a', 'simrs', null);

create temporary table ids (name text primary key, id uuid, val text) on commit drop;
grant all on ids to authenticated, service_role;

create or replace function pg_temp.act_as(p_uid text, p_aal text default 'aal1') returns void
language sql as $$
  select set_config('request.jwt.claims',
    jsonb_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
$$;

-- Rapat sampai notulen diajukan.
set local role authenticated;
select pg_temp.act_as('e0000000-0000-0000-0000-000000000001');
insert into ids (name, id)
select 'rapat', public.create_meeting(jsonb_build_object(
  'unit_id', '50000000-0000-0000-0000-0000000000a1', 'title', 'Rapat Uji 5', 'type', 'rutin',
  'security_class', 'rahasia', 'location', 'Ruang IGD',
  'start_at', now() + interval '5 minutes', 'end_at', now() + interval '65 minutes',
  'agenda', jsonb_build_array(jsonb_build_object('title', 'Agenda satu')),
  'participants', jsonb_build_array(
    jsonb_build_object('user_id', 'e0000000-0000-0000-0000-000000000002', 'role', 'notulis'),
    jsonb_build_object('user_id', 'e0000000-0000-0000-0000-000000000003', 'role', 'pimpinan_rapat'))));
select public.send_invitations(id) from ids where name = 'rapat';
select pg_temp.act_as('e0000000-0000-0000-0000-000000000003');
select public.check_in(id) from ids where name = 'rapat';
reset role;
update public.meetings set start_at = now() - interval '10 minutes' where id = (select id from ids where name = 'rapat');
set local role authenticated;
select pg_temp.act_as('e0000000-0000-0000-0000-000000000002');
select public.close_attendance(id) from ids where name = 'rapat';
select public.save_minutes((select id from ids where name = 'rapat'),
  jsonb_build_object('pembukaan', 'Dibuka',
    'agenda', (select jsonb_agg(jsonb_build_object('agenda_item_id', a.id, 'pembahasan', 'Dibahas', 'keputusan', 'Ok'))
                 from public.meeting_agenda_items a where a.meeting_id = (select id from ids where name = 'rapat'))));
select pg_temp.act_as('e0000000-0000-0000-0000-000000000008', 'aal2');
select public.grant_photo_exemption((select id from ids where name = 'rapat'), 'Uji');
select pg_temp.act_as('e0000000-0000-0000-0000-000000000002');
select public.submit_minutes((select id from ids where name = 'rapat'), 'v1');
reset role;

-- ---------------------------------------------------------------- pengesahan
set local role authenticated;
select pg_temp.act_as('e0000000-0000-0000-0000-000000000002');
select throws_ok($$ select public.approve_minutes((select id from ids where name = 'rapat')) $$,
  '42501', null, 'notulis tidak dapat mengesahkan');
select pg_temp.act_as('e0000000-0000-0000-0000-000000000008', 'aal2');
select throws_ok($$ select public.approve_minutes((select id from ids where name = 'rapat')) $$,
  '42501', null, 'Admin Pusat pun tidak dapat mengesahkan bila bukan Pimpinan Rapat');
select pg_temp.act_as('e0000000-0000-0000-0000-000000000003');
select is((select count(*)::int from public.approval_inbox() where is_mine and minutes_status = 'diajukan'), 1,
  'notulen tampil di daftar persetujuan pimpinan');
select throws_ok($$ select public.return_minutes((select id from ids where name = 'rapat'), '  ') $$,
  '23514', null, 'pengembalian tanpa catatan ditolak');
select lives_ok($$ select public.return_minutes((select id from ids where name = 'rapat'), 'Lengkapi keputusan') $$,
  'pimpinan mengembalikan notulen dengan catatan');
reset role;
select is((select status::text from public.minutes where meeting_id = (select id from ids where name = 'rapat')), 'revisi',
  'notulen berstatus revisi setelah dikembalikan');
select is((select status::text from public.meetings where id = (select id from ids where name = 'rapat')), 'notulensi',
  'rapat kembali ke tahap notulensi');
select ok(exists (select 1 from public.notifications where type = 'notulen_dikembalikan'
                   and user_id = 'e0000000-0000-0000-0000-000000000002'), 'notulis diberi tahu');

set local role authenticated;
select pg_temp.act_as('e0000000-0000-0000-0000-000000000002');
select public.submit_minutes((select id from ids where name = 'rapat'), 'v2');
select pg_temp.act_as('e0000000-0000-0000-0000-000000000003');
insert into ids (name, val)
select 'hash', (public.approve_minutes((select id from ids where name = 'rapat'), 'Sah')) ->> 'document_hash';
reset role;

select matches((select val from ids where name = 'hash'), '^[0-9a-f]{64}$', 'pengesahan menghasilkan hash dokumen');
select is((select status::text from public.meetings where id = (select id from ids where name = 'rapat')), 'final',
  'rapat menjadi final');
select is((select retain_until - (start_at at time zone 'Asia/Jakarta')::date >= 3650
             from public.meetings where id = (select id from ids where name = 'rapat')), true,
  'masa retensi 10 tahun ditetapkan');
select is((select count(*)::int from public.minutes_approvals where meeting_id = (select id from ids where name = 'rapat')), 2,
  'riwayat keputusan pengesahan tersimpan (kembali + sah)');
select throws_ok($$ update public.minutes_approvals set note = 'x' $$, '42501', null, 'riwayat pengesahan tidak dapat diubah');
select throws_ok($$ update public.minutes set return_note = 'x' where meeting_id = (select id from ids where name = 'rapat') $$,
  '42501', null, 'notulen yang disahkan dibekukan');
select ok(exists (select 1 from public.notifications where type = 'notulen_disahkan'
                   and user_id = 'e0000000-0000-0000-0000-000000000001'), 'notulen final didistribusikan');
select ok(exists (select 1 from audit.audit_logs where action = 'approve' and meeting_id = (select id from ids where name = 'rapat')),
  'pengesahan tercatat di audit');

set local role authenticated;
select pg_temp.act_as('e0000000-0000-0000-0000-000000000005');
select is((public.verify_document((select val from ids where name = 'hash'))) ->> 'valid', 'true', 'hash dokumen dapat diverifikasi');
select is((public.verify_document((select val from ids where name = 'hash'))) ->> 'meeting_id', null,
  'verifikasi tidak membuka tautan bagi yang tidak berhak');
select throws_ok($$ select public.final_document((select id from ids where name = 'rapat')) $$,
  '42501', null, 'orang luar tidak dapat membuka dokumen final rahasia');
select pg_temp.act_as('e0000000-0000-0000-0000-000000000003');
select is((public.final_document((select id from ids where name = 'rapat'))) ->> 'document_hash',
  (select val from ids where name = 'hash'), 'pimpinan membuka dokumen final dengan hash yang sama');
reset role;

-- ---------------------------------------------------------------- tindak lanjut
set local role authenticated;
select pg_temp.act_as('e0000000-0000-0000-0000-000000000005');
select throws_ok($$ select public.save_action_item(null, (select id from ids where name = 'rapat'), 'X', null, null,
    'e0000000-0000-0000-0000-000000000004', null, current_date + 7) $$, '42501', null, 'orang luar tidak dapat membuat tindak lanjut');
select pg_temp.act_as('e0000000-0000-0000-0000-000000000002');
insert into ids (name, id)
select 'tl', public.save_action_item(null, (select id from ids where name = 'rapat'), 'Kalibrasi alat', 'Detail', null,
  'e0000000-0000-0000-0000-000000000004', null, current_date - 1);
select pg_temp.act_as('e0000000-0000-0000-0000-000000000004');
select is((select count(*)::int from public.action_list('saya')), 1, 'penanggung jawab melihat tindak lanjutnya');
select is((select overdue from public.action_list('saya')), true, 'tindak lanjut lewat tenggat ditandai terlambat');
select throws_ok($$ select public.update_action_progress((select id from ids where name = 'tl'), 'dibatalkan', 0, 'x') $$,
  '42501', null, 'penanggung jawab tidak dapat membatalkan');
select lives_ok($$ select public.update_action_progress((select id from ids where name = 'tl'), 'selesai', 100, 'Sudah dikalibrasi') $$,
  'penanggung jawab menyelesaikan tindak lanjut');
select pg_temp.act_as('e0000000-0000-0000-0000-000000000005');
select is((select count(*)::int from public.action_items), 0, 'orang luar tidak melihat tindak lanjut rapat rahasia');
reset role;
select is((select progress from public.action_items where id = (select id from ids where name = 'tl')), 100, 'progres menjadi 100%');

-- ---------------------------------------------------------------- arsip dan pemusnahan
set local role authenticated;
select pg_temp.act_as('e0000000-0000-0000-0000-000000000001');
select public.archive_meeting((select id from ids where name = 'rapat'));
select pg_temp.act_as('e0000000-0000-0000-0000-00000000000a', 'aal2');
select throws_ok($$ select public.request_destruction((select id from ids where name = 'rapat'), 'Retensi habis') $$,
  '23514', null, 'pemusnahan ditolak sebelum masa retensi berakhir');
reset role;
update public.meetings set destroy_eligible_at = current_date - 1 where id = (select id from ids where name = 'rapat');
set local role authenticated;
select pg_temp.act_as('e0000000-0000-0000-0000-000000000008', 'aal2');
insert into ids (name, id) select 'musnah', public.request_destruction((select id from ids where name = 'rapat'), 'Retensi habis');
select throws_ok($$ select public.decide_destruction((select id from ids where name = 'musnah'), true) $$,
  '42501', null, 'pengusul tidak dapat menyetujui usulannya sendiri');
select pg_temp.act_as('e0000000-0000-0000-0000-000000000009', 'aal2');
select public.decide_destruction((select id from ids where name = 'musnah'), true, 'Disetujui');
select pg_temp.act_as('e0000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.meetings where id = (select id from ids where name = 'rapat')), 0,
  'rapat yang disetujui dimusnahkan tidak tampil lagi bagi penyelenggara');
reset role;
select ok(exists (select 1 from audit.audit_logs where action = 'destroy' and meeting_id = (select id from ids where name = 'rapat')),
  'pemusnahan tercatat di audit');

-- ---------------------------------------------------------------- laporan
set local role authenticated;
select pg_temp.act_as('e0000000-0000-0000-0000-000000000004');
select ok((public.report_summary(current_date - 30, current_date + 30)) ? 'per_unit', 'laporan dapat dibuat pengguna aktif');
reset role;

select * from finish();
rollback;
