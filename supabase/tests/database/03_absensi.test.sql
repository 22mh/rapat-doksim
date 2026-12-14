-- Tes modul 3: absensi internal, manual, link eksternal bertoken, penutupan, penetapan pimpinan.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(43);

-- ---------------------------------------------------------------- data uji
insert into public.units (id, level, code, name) values
  ('30000000-0000-0000-0000-0000000000d1', 'direksi', 'T3-DIR', 'Direksi Uji 3');
insert into public.units (id, parent_id, level, code, name) values
  ('30000000-0000-0000-0000-0000000000b1', '30000000-0000-0000-0000-0000000000d1', 'bagian_bidang', 'T3-YAN', 'Yanmed Uji 3'),
  ('30000000-0000-0000-0000-0000000000b2', '30000000-0000-0000-0000-0000000000d1', 'bagian_bidang', 'T3-UMUM', 'Umum Uji 3');
insert into public.units (id, parent_id, level, code, name) values
  ('30000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-0000000000b1', 'instalasi', 'T3-IGD', 'IGD Uji 3');

insert into auth.users (id, email, raw_user_meta_data) values
  ('b0000000-0000-0000-0000-000000000001', 'org3@uji.test',  '{"full_name":"Penyelenggara 3","unit_id":"30000000-0000-0000-0000-0000000000b1"}'),
  ('b0000000-0000-0000-0000-000000000002', 'not3@uji.test',  '{"full_name":"Notulis 3","unit_id":"30000000-0000-0000-0000-0000000000a1"}'),
  ('b0000000-0000-0000-0000-000000000003', 'pes3@uji.test',  '{"full_name":"Peserta 3","unit_id":"30000000-0000-0000-0000-0000000000a1"}'),
  ('b0000000-0000-0000-0000-000000000004', 'dir3@uji.test',  '{"full_name":"Direktur 3","unit_id":"30000000-0000-0000-0000-0000000000d1"}'),
  ('b0000000-0000-0000-0000-000000000005', 'luar3@uji.test', '{"full_name":"Orang Luar 3","unit_id":"30000000-0000-0000-0000-0000000000b2"}');

insert into public.user_roles (user_id, role_code, unit_id) values
  ('b0000000-0000-0000-0000-000000000001', 'penyelenggara', '30000000-0000-0000-0000-0000000000b1');

create temporary table ids (name text primary key, id uuid, token text) on commit drop;
grant all on ids to authenticated, service_role;

-- Rapat m1 dimulai 5 menit lagi (jendela absensi sudah terbuka). m2 untuk uji kandidat seri.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
insert into ids (name, id) select 'm1', public.create_meeting(jsonb_build_object(
  'unit_id', '30000000-0000-0000-0000-0000000000a1', 'title', 'Rapat Absensi', 'type', 'koordinasi',
  'location', 'Ruang IGD', 'start_at', now() + interval '5 minutes', 'end_at', now() + interval '65 minutes',
  'agenda', jsonb_build_array(jsonb_build_object('title', 'Agenda')),
  'participants', jsonb_build_array(
    jsonb_build_object('user_id', 'b0000000-0000-0000-0000-000000000002', 'role', 'notulis'),
    jsonb_build_object('user_id', 'b0000000-0000-0000-0000-000000000003', 'role', 'peserta'),
    jsonb_build_object('user_id', 'b0000000-0000-0000-0000-000000000004', 'role', 'pimpinan_rapat'),
    jsonb_build_object('ext_name', 'Tamu Dinkes', 'ext_org', 'Dinas Kesehatan', 'ext_email', 'tamu3@dinkes.test', 'role', 'narasumber')
  )));
insert into ids (name, id) select 'm2', public.create_meeting(jsonb_build_object(
  'unit_id', '30000000-0000-0000-0000-0000000000a1', 'title', 'Rapat Seri', 'type', 'rutin',
  'location', 'Ruang IGD', 'start_at', now() + interval '5 minutes', 'end_at', now() + interval '65 minutes',
  'agenda', jsonb_build_array(jsonb_build_object('title', 'Agenda')),
  'participants', jsonb_build_array(
    jsonb_build_object('user_id', 'b0000000-0000-0000-0000-000000000002', 'role', 'notulis'),
    jsonb_build_object('user_id', 'b0000000-0000-0000-0000-000000000003', 'role', 'peserta')
  )));
select public.send_invitations((select id from ids where name = 'm1'));
select public.send_invitations((select id from ids where name = 'm2'));
reset role;

-- ---------------------------------------------------------------- absensi internal
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-000000000005","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.check_in((select id from ids where name = 'm1')) $$,
  '42501', null, 'bukan peserta tidak dapat absen');
select is((select count(*)::int from public.attendance), 0, 'orang luar tidak dapat membaca absensi');
select is(public.attendance_state((select id from ids where name = 'm1')), null, 'orang luar tidak mendapat status absensi');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}', true);
select is(public.attendance_state((select id from ids where name = 'm1')) -> 'open', 'true'::jsonb,
  'jendela absensi terbuka sebelum rapat mulai');
select is((public.check_in((select id from ids where name = 'm1'))).status, 'hadir'::public.attendance_status,
  'peserta internal tercatat hadir lewat tombol');
select is(public.attendance_state((select id from ids where name = 'm1')) ->> 'my_status', 'hadir',
  'status absensi diri terbaca');
select is((public.check_in((select id from ids where name = 'm1'))).method, 'login'::public.attendance_method,
  'absen ulang tidak menggandakan catatan');
select is((select status from public.meetings where id = (select id from ids where name = 'm1')),
  'berlangsung'::public.meeting_status, 'rapat otomatis berstatus berlangsung');
select throws_ok($$ select public.record_attendance(
    (select mp.id from public.meeting_participants mp where mp.meeting_id = (select id from ids where name = 'm1')
        and mp.user_id = 'b0000000-0000-0000-0000-000000000004'), 'hadir') $$,
  '42501', null, 'peserta biasa tidak dapat mencatat absensi orang lain');
select throws_ok($$ insert into public.attendance (meeting_id, participant_id, status, method)
    select meeting_id, id, 'hadir', 'manual' from public.meeting_participants
     where meeting_id = (select id from ids where name = 'm1') limit 1 $$,
  '42501', null, 'tabel absensi tidak dapat ditulis langsung');
select throws_ok($$ select token_hash from public.attendance_tokens $$,
  '42501', null, 'hash token tidak dapat dibaca aplikasi');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.record_attendance(
    (select mp.id from public.meeting_participants mp where mp.meeting_id = (select id from ids where name = 'm1')
        and mp.user_id = 'b0000000-0000-0000-0000-000000000001'), 'izin') $$,
  '23514', null, 'izin tanpa alasan ditolak');
select is((public.record_attendance(
    (select mp.id from public.meeting_participants mp where mp.meeting_id = (select id from ids where name = 'm1')
        and mp.user_id = 'b0000000-0000-0000-0000-000000000001'), 'izin', 'Dinas luar')).method,
  'manual'::public.attendance_method, 'notulis mencatat izin secara manual');
select throws_ok($$ select public.create_attendance_token((select id from ids where name = 'm1')) $$,
  '42501', null, 'notulis tidak dapat membuat link absensi eksternal');
reset role;

-- ---------------------------------------------------------------- link eksternal
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
insert into ids (name, id, token)
  select 'umum', (t ->> 'id')::uuid, t ->> 'token'
    from public.create_attendance_token((select id from ids where name = 'm1'), 'QR ruang rapat') t;
insert into ids (name, id, token)
  select 'satu', (t ->> 'id')::uuid, t ->> 'token'
    from public.create_attendance_token((select id from ids where name = 'm1'), 'Sekali pakai', 1) t;
insert into ids (name, id, token)
  select 'cabut', (t ->> 'id')::uuid, t ->> 'token'
    from public.create_attendance_token((select id from ids where name = 'm1')) t;
select public.revoke_attendance_token((select id from ids where name = 'cabut'));
select throws_ok($$ select public.public_attendance_info((select token from ids where name = 'umum')) $$,
  '42501', null, 'pengguna aplikasi tidak dapat memanggil RPC absensi publik');
reset role;

select ok((select token ~ '^[A-Za-z0-9_-]{43}$' from ids where name = 'umum'), 'token 43 karakter base64url');
select is((select token_hash from public.attendance_tokens where id = (select id from ids where name = 'umum')),
          encode(sha256(convert_to((select token from ids where name = 'umum'), 'UTF8')), 'hex'),
          'database hanya menyimpan hash SHA-256 token');

set local role anon;
select throws_ok($$ select public.public_attendance_submit('x', '{}') $$,
  '42501', null, 'anon tidak dapat memanggil RPC absensi publik langsung');
reset role;

set local role service_role;
select is((select array_agg(k order by k) from jsonb_object_keys(
            public.public_attendance_info((select token from ids where name = 'umum'))) k),
  array['end_at', 'location', 'name', 'org', 'personal', 'position', 'start_at', 'title'],
  'info publik hanya judul, waktu, tempat (tanpa data peserta lain)');
select throws_ok($$ select public.public_attendance_info('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA') $$,
  'P0001', 'TOKEN_TIDAK_VALID', 'token asing ditolak');
select throws_ok($$ select public.public_attendance_info((select token from ids where name = 'cabut')) $$,
  'P0001', 'TOKEN_DICABUT', 'token yang dicabut ditolak');
select throws_ok($$ select public.public_attendance_submit((select token from ids where name = 'umum'),
    '{"name":"Tamu Dinkes","org":"Dinas Kesehatan","email":"tamu3@dinkes.test"}') $$,
  'P0001', 'TANDA_TANGAN_WAJIB', 'tanda tangan wajib');
select is((public.public_attendance_submit((select token from ids where name = 'umum'),
    '{"name":"Tamu Dinkes","org":"Dinas Kesehatan","email":"TAMU3@dinkes.test","signature":"data:image/png;base64,iVBORw0KGgo="}',
    '203.0.113.5', 'uji')) ->> 'status', 'hadir', 'peserta eksternal terdaftar tercatat hadir lewat token');
select is((select count(*)::int from public.meeting_participants
            where meeting_id = (select id from ids where name = 'm1') and user_id is null), 1,
  'email yang cocok tidak menambah peserta baru');
select throws_ok($$ select public.public_attendance_submit((select token from ids where name = 'umum'),
    '{"name":"Tamu Dinkes","org":"Dinas Kesehatan","email":"tamu3@dinkes.test","signature":"data:image/png;base64,iVBORw0KGgo="}') $$,
  'P0001', 'SUDAH_HADIR', 'absen ganda lewat token ditolak');
select is((public.public_attendance_submit((select token from ids where name = 'satu'),
    '{"name":"Tamu Baru","org":"Puskesmas","signature":"data:image/png;base64,iVBORw0KGgo="}')) ->> 'status', 'hadir',
  'tamu yang tidak terdaftar ditambahkan sebagai peserta eksternal');
select throws_ok($$ select public.public_attendance_info((select token from ids where name = 'satu')) $$,
  'P0001', 'TOKEN_HABIS', 'token sekali pakai tidak dapat dipakai lagi');
select is(array[public.public_rate_check('uji', 2, 60), public.public_rate_check('uji', 2, 60),
                public.public_rate_check('uji', 2, 60)],
  array[true, true, false], 'batas laju menolak permintaan ketiga');
reset role;

update public.attendance_tokens set starts_at = now() - interval '3 hours', expires_at = now() - interval '1 minute'
 where id = (select id from ids where name = 'umum');
set local role service_role;
select throws_ok($$ select public.public_attendance_info((select token from ids where name = 'umum')) $$,
  'P0001', 'TOKEN_KEDALUWARSA', 'token kedaluwarsa ditolak');
reset role;

-- Link pribadi lewat email: token asli ada di antrean sampai terkirim, lalu dihapus.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select is(public.send_external_attendance_links((select id from ids where name = 'm2')), 0,
  'tanpa peserta eksternal tidak ada link yang dikirim');
reset role;
insert into public.meeting_participants (meeting_id, ext_name, ext_email)
  values ((select id from ids where name = 'm2'), 'Tamu Email', 'email3@luar.test');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select is(public.send_external_attendance_links((select id from ids where name = 'm2')), 1,
  'link pribadi diantrekan untuk peserta eksternal ber-email');
reset role;
select ok((select link ~ '^/hadir/[A-Za-z0-9_-]{43}$' from public.notifications where type = 'link_absensi'),
  'email berisi link /hadir/{token}');
set local role service_role;
select public.complete_email_notification((select id from public.notifications where type = 'link_absensi'), true);
reset role;
select is((select link from public.notifications where type = 'link_absensi'), null,
  'token dihapus dari antrean setelah email terkirim');

-- ---------------------------------------------------------------- penutupan dan pimpinan
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.close_attendance((select id from ids where name = 'm1')) $$,
  '23514', null, 'absensi tidak dapat ditutup sebelum rapat mulai');
reset role;

update public.meetings set start_at = now() - interval '10 minutes'
 where id in (select id from ids where name in ('m1', 'm2'));

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}', true);
select is((public.check_in((select id from ids where name = 'm1'))).status, 'hadir'::public.attendance_status,
  'masih dalam batas toleransi terlambat tercatat hadir');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select is((select array_agg(rule) from public.chair_candidates((select id from ids where name = 'm1'))),
  array['pimpinan_ditandai'], 'peserta berperan pimpinan rapat diutamakan');
select is((public.close_attendance((select id from ids where name = 'm1'))) ->> 'chair_id',
  'b0000000-0000-0000-0000-000000000004', 'pimpinan rapat ditetapkan otomatis');
reset role;

select is((select status from public.meetings where id = (select id from ids where name = 'm1')),
  'notulensi'::public.meeting_status, 'rapat masuk tahap notulensi setelah absensi ditutup');
select is((select count(*)::int from public.attendance_tokens
            where meeting_id = (select id from ids where name = 'm1') and revoked_at is null), 0,
  'semua link absensi dicabut saat absensi ditutup');
select is((select count(*)::int from public.attendance a join public.meeting_participants mp on mp.id = a.participant_id
            where a.meeting_id = (select id from ids where name = 'm1') and a.status = 'tidak_hadir'), 1,
  'peserta tanpa catatan otomatis tidak hadir (notulis)');

-- m2: dua peserta dari unit setara, tanpa pimpinan ditandai -> penyelenggara wajib memilih.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}', true);
select public.check_in((select id from ids where name = 'm2'));
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select public.check_in((select id from ids where name = 'm2'));
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.close_attendance((select id from ids where name = 'm2')) $$,
  'P0001', null, 'kandidat seri: penutupan meminta pilihan penyelenggara');
select throws_ok($$ select public.close_attendance((select id from ids where name = 'm2'),
    'b0000000-0000-0000-0000-000000000005') $$,
  '23514', null, 'pilihan di luar kandidat ditolak');
select is((public.close_attendance((select id from ids where name = 'm2'),
    'b0000000-0000-0000-0000-000000000003')) ->> 'rule', 'dipilih_penyelenggara',
  'penyelenggara memilih salah satu kandidat seri');
reset role;

select * from finish();
rollback;
