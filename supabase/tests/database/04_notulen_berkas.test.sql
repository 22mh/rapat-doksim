-- Tes modul 4: hak baca notulen (terbuka/rahasia), simpan, pengajuan, versi, berkas, foto wajib.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(37);

-- ---------------------------------------------------------------- data uji
insert into public.units (id, level, code, name) values
  ('40000000-0000-0000-0000-0000000000d1', 'direksi', 'T4-DIR', 'Direksi Uji 4');
insert into public.units (id, parent_id, level, code, name) values
  ('40000000-0000-0000-0000-0000000000b1', '40000000-0000-0000-0000-0000000000d1', 'bagian_bidang', 'T4-YAN', 'Yanmed Uji 4'),
  ('40000000-0000-0000-0000-0000000000b2', '40000000-0000-0000-0000-0000000000d1', 'bagian_bidang', 'T4-UMUM', 'Umum Uji 4');
insert into public.units (id, parent_id, level, code, name) values
  ('40000000-0000-0000-0000-0000000000a1', '40000000-0000-0000-0000-0000000000b1', 'instalasi', 'T4-IGD', 'IGD Uji 4'),
  ('40000000-0000-0000-0000-0000000000a2', '40000000-0000-0000-0000-0000000000b1', 'instalasi', 'T4-IRNA', 'IRNA Uji 4');

insert into auth.users (id, email, raw_user_meta_data) values
  ('d0000000-0000-0000-0000-000000000001', 'org4@uji.test',    '{"full_name":"Penyelenggara 4","unit_id":"40000000-0000-0000-0000-0000000000b1"}'),
  ('d0000000-0000-0000-0000-000000000002', 'not4@uji.test',    '{"full_name":"Notulis 4","unit_id":"40000000-0000-0000-0000-0000000000a1"}'),
  ('d0000000-0000-0000-0000-000000000003', 'pim4@uji.test',    '{"full_name":"Pimpinan 4","unit_id":"40000000-0000-0000-0000-0000000000a1"}'),
  ('d0000000-0000-0000-0000-000000000004', 'pesx4@uji.test',   '{"full_name":"Peserta Unit Lain 4","unit_id":"40000000-0000-0000-0000-0000000000b2"}'),
  ('d0000000-0000-0000-0000-000000000005', 'satu4@uji.test',   '{"full_name":"Rekan Satu Unit 4","unit_id":"40000000-0000-0000-0000-0000000000a1"}'),
  ('d0000000-0000-0000-0000-000000000006', 'sibling4@uji.test','{"full_name":"Unit Saudara 4","unit_id":"40000000-0000-0000-0000-0000000000a2"}'),
  ('d0000000-0000-0000-0000-000000000007', 'dir4@uji.test',    '{"full_name":"Direktur 4","unit_id":"40000000-0000-0000-0000-0000000000d1"}'),
  ('d0000000-0000-0000-0000-000000000008', 'admin4@uji.test',  '{"full_name":"Admin 4"}');

insert into public.user_roles (user_id, role_code, unit_id) values
  ('d0000000-0000-0000-0000-000000000001', 'penyelenggara', '40000000-0000-0000-0000-0000000000b1'),
  ('d0000000-0000-0000-0000-000000000008', 'admin_pusat', null);

create temporary table ids (name text primary key, id uuid, val text) on commit drop;
grant all on ids to authenticated, service_role;

-- Dua rapat (terbuka, rahasia) sampai tahap notulensi.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
insert into ids (name, id)
select v.name, public.create_meeting(jsonb_build_object(
  'unit_id', '40000000-0000-0000-0000-0000000000a1', 'title', 'Rapat ' || v.name, 'type', 'rutin',
  'security_class', v.cls, 'location', 'Ruang IGD',
  'start_at', now() + interval '5 minutes', 'end_at', now() + interval '65 minutes',
  'agenda', jsonb_build_array(jsonb_build_object('title', 'Agenda satu'), jsonb_build_object('title', 'Agenda dua')),
  'participants', jsonb_build_array(
    jsonb_build_object('user_id', 'd0000000-0000-0000-0000-000000000002', 'role', 'notulis'),
    jsonb_build_object('user_id', 'd0000000-0000-0000-0000-000000000003', 'role', 'pimpinan_rapat'),
    jsonb_build_object('user_id', 'd0000000-0000-0000-0000-000000000004', 'role', 'peserta'))))
  from (values ('terbuka', 'terbuka'), ('rahasia', 'rahasia')) v(name, cls);
select public.send_invitations(id) from ids where name in ('terbuka', 'rahasia');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}', true);
select public.check_in(id) from ids where name in ('terbuka', 'rahasia');
reset role;
update public.meetings set start_at = now() - interval '10 minutes' where id in (select id from ids);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select public.close_attendance(id) from ids where name in ('terbuka', 'rahasia');
reset role;

-- ---------------------------------------------------------------- menulis notulen
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.save_minutes((select id from ids where name = 'terbuka'), '{}') $$,
  '42501', null, 'peserta biasa tidak dapat menulis notulen');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select is(jsonb_array_length((public.get_minutes((select id from ids where name = 'terbuka'))) -> 'content' -> 'agenda'), 2,
  'template notulen berisi satu bagian per agenda');
insert into ids (name, val)
select 'base_terbuka', public.save_minutes((select id from ids where name = 'terbuka'),
  jsonb_build_object('pembukaan', 'Rapat dibuka pukul 09.00', 'liar', 'diabaikan',
    'agenda', (select jsonb_agg(jsonb_build_object('agenda_item_id', a.id, 'pembahasan', 'Dibahas ' || a.title, 'keputusan', 'Disepakati'))
                 from public.meeting_agenda_items a where a.meeting_id = (select id from ids where name = 'terbuka'))))::text;
select public.save_minutes((select id from ids where name = 'rahasia'), '{"pembukaan":"Rahasia"}');
select ok(not ((select content from public.minutes where meeting_id = (select id from ids where name = 'terbuka')) ? 'liar'),
  'kunci tidak dikenal dibuang saat disimpan');
select is((select content -> 'agenda' -> 0 ->> 'title' from public.minutes
            where meeting_id = (select id from ids where name = 'terbuka')), 'Agenda satu',
  'judul agenda diambil dari rapat, bukan dari klien');
select throws_ok($$ select public.save_minutes((select id from ids where name = 'terbuka'), '{"pembukaan":"x"}',
    now() - interval '1 day') $$,
  'P0001', null, 'simpan dengan versi usang ditolak (cegah menimpa)');
select throws_ok($$ update public.minutes set content = '{}' $$,
  '42501', null, 'tabel notulen tidak dapat diubah langsung');
select throws_ok($$ select public.submit_minutes((select id from ids where name = 'terbuka')) $$,
  '23514', null, 'pengajuan tanpa foto ditolak');
select ok((public.minutes_state((select id from ids where name = 'terbuka')) -> 'missing')::text ~ 'foto',
  'daftar kekurangan menyebut foto');
reset role;

-- ---------------------------------------------------------------- hak baca notulen
create temporary table seen (who text, meeting text, n int) on commit drop;
grant all on seen to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-0000-0000-000000000005","role":"authenticated","aal":"aal1"}', true);
insert into seen select 'satu', i.name, count(m.id) from ids i left join public.minutes m on m.meeting_id = i.id
 where i.name in ('terbuka', 'rahasia') group by i.name;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}', true);
insert into seen select 'peserta_lain', i.name, count(m.id) from ids i left join public.minutes m on m.meeting_id = i.id
 where i.name in ('terbuka', 'rahasia') group by i.name;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-0000-0000-000000000006","role":"authenticated","aal":"aal1"}', true);
insert into seen select 'saudara', i.name, count(m.id) from ids i left join public.minutes m on m.meeting_id = i.id
 where i.name in ('terbuka', 'rahasia') group by i.name;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-0000-0000-000000000007","role":"authenticated","aal":"aal1"}', true);
insert into seen select 'direktur', i.name, count(m.id) from ids i left join public.minutes m on m.meeting_id = i.id
 where i.name in ('terbuka', 'rahasia') group by i.name;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
insert into seen select 'induk_penyelenggara', i.name, count(m.id) from ids i left join public.minutes m on m.meeting_id = i.id
 where i.name in ('terbuka', 'rahasia') group by i.name;
reset role;

select is((select n from seen where who = 'satu' and meeting = 'terbuka'), 1, 'rekan satu unit membaca notulen terbuka');
select is((select n from seen where who = 'satu' and meeting = 'rahasia'), 0, 'rekan satu unit tidak membaca notulen rahasia');
select is((select n from seen where who = 'peserta_lain' and meeting = 'terbuka'), 1, 'peserta dari unit lain membaca notulen terbuka');
select is((select n from seen where who = 'peserta_lain' and meeting = 'rahasia'), 0, 'peserta dari unit lain tidak membaca notulen rahasia');
select is((select n from seen where who = 'saudara' and meeting = 'terbuka'), 0, 'unit saudara bukan peserta tidak membaca notulen');
select is((select n from seen where who = 'direktur' and meeting = 'rahasia'), 1, 'unit induk membaca notulen rahasia');
select is((select n from seen where who = 'induk_penyelenggara' and meeting = 'rahasia'), 1, 'bidang induk membaca notulen rahasia');

insert into public.access_permissions (meeting_id, grantee_user_id, scope, status, reason, requested_by, decided_by, decided_at)
values ((select id from ids where name = 'rahasia'), 'd0000000-0000-0000-0000-000000000005', 'lihat_notulen', 'disetujui',
        'Audit mutu', 'd0000000-0000-0000-0000-000000000005', 'd0000000-0000-0000-0000-000000000008', now());
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-0000-0000-000000000005","role":"authenticated","aal":"aal1"}', true);
select is((select count(*)::int from public.minutes where meeting_id = (select id from ids where name = 'rahasia')), 1,
  'izin lihat_notulen yang disetujui membuka notulen rahasia');
reset role;

-- ---------------------------------------------------------------- berkas
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.prepare_upload((select id from ids where name = 'terbuka'), 'foto', 'a.jpg', 'image/jpeg', 1000) $$,
  '42501', null, 'peserta biasa tidak dapat mengunggah foto');
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.prepare_upload((select id from ids where name = 'terbuka'), 'notulen_final', 'a.pdf', 'application/pdf', 1000) $$,
  '42501', null, 'dokumen sistem tidak dapat diunggah pengguna');
select throws_ok($$ select public.prepare_upload((select id from ids where name = 'terbuka'), 'foto', 'a.jpg', 'image/jpeg', 11000000) $$,
  '23514', null, 'foto di atas 10 MB ditolak');
select throws_ok($$ select public.prepare_upload((select id from ids where name = 'terbuka'), 'foto', 'a.pdf', 'application/pdf', 1000) $$,
  '23514', null, 'foto harus berupa gambar');
insert into ids (name, id)
select 'foto', (public.prepare_upload((select id from ids where name = 'terbuka'), 'foto', 'kegiatan.jpg', 'image/jpeg', 2048, 'Suasana rapat') ->> 'id')::uuid;
select throws_ok($$ select public.complete_upload((select id from ids where name = 'foto'), 'd0000000-0000-0000-0000-000000000002', repeat('a', 64), 2048, 'image/jpeg') $$,
  '42501', null, 'pengguna tidak dapat menandai unggahan selesai sendiri');
select is((select count(*)::int from public.attachments where id = (select id from ids where name = 'foto')), 0,
  'unggahan yang belum diverifikasi tidak terlihat');
reset role;

set local role service_role;
select throws_ok($$ select public.complete_upload((select id from ids where name = 'foto'), 'd0000000-0000-0000-0000-000000000002', repeat('a', 64), 2048, 'image/png') $$,
  '23514', null, 'isi berkas yang tidak sesuai jenisnya ditolak');
select is((public.complete_upload((select id from ids where name = 'foto'), 'd0000000-0000-0000-0000-000000000002', repeat('a', 64), 2048, 'image/jpeg')).status,
  'aktif', 'unggahan terverifikasi menjadi aktif');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-0000-0000-000000000006","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.authorize_file((select id from ids where name = 'foto')) $$,
  '42501', null, 'pengguna tanpa hak baca notulen tidak dapat membuka foto');
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}', true);
select is(public.authorize_file((select id from ids where name = 'foto')) ->> 'path',
  (select id from ids where name = 'terbuka') || '/foto/' || (select id from ids where name = 'foto'),
  'peserta dapat membuka foto lewat signed URL');
reset role;
select is((select count(*)::int from audit.audit_logs where action = 'download' and entity_id = (select id::text from ids where name = 'foto')), 1,
  'setiap unduhan tercatat di audit');

-- ---------------------------------------------------------------- pengajuan dan versi
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select is(public.submit_minutes((select id from ids where name = 'terbuka'), 'Versi pertama'), 1, 'notulen diajukan sebagai versi 1');
select throws_ok($$ select public.save_minutes((select id from ids where name = 'terbuka'), '{"pembukaan":"ubah"}') $$,
  '23514', null, 'notulen yang diajukan tidak dapat diubah');
select throws_ok($$ select public.delete_attachment((select id from ids where name = 'foto')) $$,
  '23514', null, 'foto tidak dapat dihapus setelah notulen diajukan');
reset role;
select is((select status from public.meetings where id = (select id from ids where name = 'terbuka')),
  'menunggu_pengesahan'::public.meeting_status, 'rapat menunggu pengesahan');
select is((select count(*)::int from public.notifications where type = 'pengesahan_notulen'
            and user_id = 'd0000000-0000-0000-0000-000000000003' and channel = 'in_app'), 1,
  'pimpinan rapat menerima notifikasi pengesahan');
select throws_ok($$ update public.minutes_versions set content = '{}' $$,
  '42501', null, 'riwayat versi tidak dapat diubah');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select public.withdraw_minutes((select id from ids where name = 'terbuka'));
reset role;
select is((select status::text || '/' || (select status::text from public.meetings where id = mi.meeting_id)
             from public.minutes mi where meeting_id = (select id from ids where name = 'terbuka')),
  'revisi/notulensi', 'pengajuan ditarik kembali untuk diperbaiki');

-- ---------------------------------------------------------------- pengecualian foto
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select is(public.request_photo_exemption((select id from ids where name = 'rahasia'), 'Rapat rahasia tanpa dokumentasi foto'), 1,
  'permintaan pengecualian dikirim ke Admin Pusat');
select throws_ok($$ select public.grant_photo_exemption((select id from ids where name = 'rahasia'), 'x') $$,
  '42501', null, 'notulis tidak dapat memberi pengecualian foto');
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-0000-0000-000000000008","role":"authenticated","aal":"aal2"}', true);
select public.grant_photo_exemption((select id from ids where name = 'rahasia'), 'Rapat rahasia');
select is(public.meeting_completeness((select id from ids where name = 'rahasia')) -> 'foto', 'true'::jsonb,
  'pengecualian foto memenuhi butir foto');
reset role;

select * from finish();
rollback;
