-- Tes modul 2: pembuatan rapat, penomoran, visibilitas, undangan, notifikasi, status.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(28);

-- ---------------------------------------------------------------- data uji
insert into public.units (id, level, code, name) values
  ('20000000-0000-0000-0000-0000000000d1', 'direksi', 'T2-DIR', 'Direksi Uji');
insert into public.units (id, parent_id, level, code, name) values
  ('20000000-0000-0000-0000-0000000000b1', '20000000-0000-0000-0000-0000000000d1', 'bagian_bidang', 'T2-YAN', 'Bidang Yanmed Uji'),
  ('20000000-0000-0000-0000-0000000000b2', '20000000-0000-0000-0000-0000000000d1', 'bagian_bidang', 'T2-UMUM', 'Bagian Umum Uji');
insert into public.units (id, parent_id, level, code, name) values
  ('20000000-0000-0000-0000-0000000000a1', '20000000-0000-0000-0000-0000000000b1', 'instalasi', 'T2-IGD', 'IGD Uji');

insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-0000-0000-000000000001', 'penyelenggara@uji.test', '{"full_name":"Penyelenggara Yanmed","unit_id":"20000000-0000-0000-0000-0000000000b1"}'),
  ('a0000000-0000-0000-0000-000000000002', 'notulis@uji.test',       '{"full_name":"Notulis IGD","unit_id":"20000000-0000-0000-0000-0000000000a1"}'),
  ('a0000000-0000-0000-0000-000000000003', 'umum1@uji.test',         '{"full_name":"Staf Umum Diundang","unit_id":"20000000-0000-0000-0000-0000000000b2"}'),
  ('a0000000-0000-0000-0000-000000000004', 'umum2@uji.test',         '{"full_name":"Staf Umum Lain","unit_id":"20000000-0000-0000-0000-0000000000b2"}'),
  ('a0000000-0000-0000-0000-000000000005', 'direktur@uji.test',      '{"full_name":"Direktur","unit_id":"20000000-0000-0000-0000-0000000000d1"}');

insert into public.user_roles (user_id, role_code, unit_id) values
  ('a0000000-0000-0000-0000-000000000001', 'penyelenggara', '20000000-0000-0000-0000-0000000000b1');

create temporary table ids (name text primary key, id uuid) on commit drop;
grant all on ids to authenticated;

-- ---------------------------------------------------------------- pembuatan rapat
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}', true);
select throws_ok(
  $$ select public.create_meeting('{"unit_id":"20000000-0000-0000-0000-0000000000a1","title":"Liar","type":"rutin","location":"R1","start_at":"2026-12-20T09:00:00+07:00","end_at":"2026-12-20T10:00:00+07:00","agenda":[{"title":"A"}]}') $$,
  '42501', null,
  'pengguna tanpa peran Penyelenggara tidak dapat membuat rapat'
);
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select throws_ok(
  $$ select public.create_meeting('{"unit_id":"20000000-0000-0000-0000-0000000000a1","title":"Tanpa agenda","type":"rutin","location":"R1","start_at":"2026-12-20T09:00:00+07:00","end_at":"2026-12-20T10:00:00+07:00","agenda":[]}') $$,
  '23514', null,
  'rapat tanpa agenda ditolak'
);
select throws_ok(
  $$ select public.create_meeting('{"unit_id":"20000000-0000-0000-0000-0000000000a1","title":"Waktu salah","type":"rutin","location":"R1","start_at":"2026-12-20T10:00:00+07:00","end_at":"2026-12-20T09:00:00+07:00","agenda":[{"title":"A"}]}') $$,
  '23514', null,
  'waktu selesai sebelum mulai ditolak'
);

insert into ids select 'm1', public.create_meeting($j${
  "unit_id": "20000000-0000-0000-0000-0000000000a1",
  "title": "Rapat Koordinasi IGD",
  "type": "koordinasi",
  "security_class": "terbuka",
  "location": "Ruang Rapat IGD",
  "start_at": "2099-12-20T09:00:00+07:00",
  "end_at": "2099-12-20T11:00:00+07:00",
  "agenda": [{"title": "Evaluasi waktu tanggap"}, {"title": "Lain-lain"}],
  "participants": [
    {"user_id": "a0000000-0000-0000-0000-000000000002", "role": "notulis"},
    {"user_id": "a0000000-0000-0000-0000-000000000003", "role": "peserta"},
    {"ext_name": "dr. Tamu", "ext_org": "Dinas Kesehatan", "ext_email": "tamu@dinkes.test", "role": "narasumber"}
  ]
}$j$::jsonb);
insert into ids select 'm2', public.create_meeting('{"unit_id":"20000000-0000-0000-0000-0000000000a1","title":"Rapat Kedua","type":"rutin","location":"R2","start_at":"2099-12-21T09:00:00+07:00","end_at":"2099-12-21T10:00:00+07:00","agenda":[{"title":"A"}]}');

select is((select number from public.meetings where id = (select id from ids where name = 'm1')),
          'T2-IGD/RPT/001/XII/2099', 'nomor rapat mengikuti format dan urutan per unit');
select is((select number from public.meetings where id = (select id from ids where name = 'm2')),
          'T2-IGD/RPT/002/XII/2099', 'nomor rapat berikutnya bertambah satu');
select is((select count(*)::int from public.meeting_participants where meeting_id = (select id from ids where name = 'm1')),
          4, 'penyelenggara otomatis ditambahkan sebagai peserta');
select is((select notulis_id from public.meetings where id = (select id from ids where name = 'm1')),
          'a0000000-0000-0000-0000-000000000002'::uuid, 'notulis rapat diambil dari peserta berperan notulis');
select is((select count(*)::int from public.meeting_agenda_items where meeting_id = (select id from ids where name = 'm1')),
          2, 'agenda tersimpan berurutan');

select throws_ok(
  $$ update public.meetings set status = 'final' where id = (select id from ids where name = 'm1') $$,
  '42501', null,
  'status rapat tidak dapat diubah langsung tanpa alur resmi'
);
select throws_ok(
  $$ update public.meetings set number = 'X' where id = (select id from ids where name = 'm1') $$,
  '23514', null,
  'nomor rapat tidak dapat diubah'
);
reset role;

-- ---------------------------------------------------------------- visibilitas
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}', true);
select is((select count(*)::int from public.meetings where id = (select id from ids where name = 'm1')), 1,
          'peserta dari unit lain dapat melihat rapat yang ia hadiri');
select is((select count(*)::int from public.meetings where id = (select id from ids where name = 'm2')), 0,
          'peserta unit lain tidak melihat rapat yang tidak ia hadiri');
update public.meetings set title = 'Dibajak' where id = (select id from ids where name = 'm1');
select is((select title from public.meetings where id = (select id from ids where name = 'm1')), 'Rapat Koordinasi IGD',
          'peserta biasa tidak dapat mengubah rapat');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}', true);
select is((select count(*)::int from public.meetings where unit_id = '20000000-0000-0000-0000-0000000000a1'), 0,
          'pegawai unit lain yang tidak diundang tidak melihat rapat');
select lives_ok(
  $$ insert into public.access_permissions (meeting_id, grantee_user_id, scope, reason, requested_by)
     values ((select id from ids where name = 'm2'), 'a0000000-0000-0000-0000-000000000004', 'lihat_notulen', 'Audit internal', 'a0000000-0000-0000-0000-000000000004') $$,
  'pengguna dapat mengajukan izin akses untuk dirinya'
);
select throws_ok(
  $$ insert into public.access_permissions (meeting_id, grantee_user_id, scope, reason, requested_by, status, decided_by, decided_at)
     values ((select id from ids where name = 'm2'), 'a0000000-0000-0000-0000-000000000004', 'lihat_notulen', 'x', 'a0000000-0000-0000-0000-000000000004', 'disetujui', 'a0000000-0000-0000-0000-000000000004', now()) $$,
  '42501', null,
  'pengguna tidak dapat menyetujui izinnya sendiri'
);
reset role;

update public.access_permissions
   set status = 'disetujui', decided_by = 'a0000000-0000-0000-0000-000000000005', decided_at = now()
 where grantee_user_id = 'a0000000-0000-0000-0000-000000000004';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}', true);
select is((select count(*)::int from public.meetings where id = (select id from ids where name = 'm2')), 1,
          'izin yang disetujui Admin Pusat membuka akses rapat');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000005","role":"authenticated","aal":"aal1"}', true);
select is((select count(*)::int from public.meetings where unit_id = '20000000-0000-0000-0000-0000000000a1'), 2,
          'unit induk (direksi) melihat seluruh rapat unit di bawahnya');
reset role;

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ select * from public.meetings $$, '42501', null, 'anon tidak dapat membaca rapat');
reset role;

-- ---------------------------------------------------------------- undangan dan notifikasi
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
select is(public.send_invitations((select id from ids where name = 'm1')), 4, 'undangan dikirim ke 4 peserta');
select is((select status::text from public.meetings where id = (select id from ids where name = 'm1')), 'terjadwal',
          'mengirim undangan menjadwalkan rapat');
select throws_ok(
  $$ select public.claim_email_notifications(10) $$,
  '42501', null,
  'pengguna tidak dapat mengambil antrean email'
);
select throws_ok(
  $$ select public.set_meeting_status((select id from ids where name = 'm1'), 'dibatalkan', '') $$,
  '23514', null,
  'pembatalan tanpa alasan ditolak'
);
reset role;

select is((select count(*)::int from public.notifications
            where meeting_id = (select id from ids where name = 'm1') and type = 'undangan' and channel = 'email'),
          4, 'email undangan diantrekan, termasuk untuk peserta eksternal');
select is((select link from public.notifications
            where meeting_id = (select id from ids where name = 'm1') and email = 'tamu@dinkes.test'),
          null, 'email peserta eksternal tidak memuat tautan aplikasi');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}', true);
select is((select count(*)::int from public.notifications), 1, 'peserta hanya melihat notifikasi in-app miliknya');
select is(public.mark_notifications_read(), 1, 'peserta dapat menandai notifikasinya dibaca');
reset role;

-- Perubahan jadwal setelah undangan terkirim memberi tahu peserta.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
update public.meetings set location = 'Aula Utama' where id = (select id from ids where name = 'm1');
reset role;
select ok((select count(*) from public.notifications
            where meeting_id = (select id from ids where name = 'm1') and type = 'perubahan_jadwal') >= 4,
          'perubahan tempat setelah undangan memicu notifikasi');

select * from finish();
rollback;
