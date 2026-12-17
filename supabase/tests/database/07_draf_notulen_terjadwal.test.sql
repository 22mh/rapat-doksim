-- Tes: draf notulen dapat disiapkan saat rapat masih terjadwal, tetapi belum dapat diajukan.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(5);

insert into public.units (id, level, code, name) values
  ('70000000-0000-0000-0000-0000000000a1', 'instalasi', 'T7-IGD', 'IGD Uji 7');
insert into auth.users (id, email, raw_user_meta_data) values
  ('a7000000-0000-0000-0000-000000000001', 'org7@uji.test', '{"full_name":"Penyelenggara 7","unit_id":"70000000-0000-0000-0000-0000000000a1"}'),
  ('a7000000-0000-0000-0000-000000000002', 'not7@uji.test', '{"full_name":"Notulis 7","unit_id":"70000000-0000-0000-0000-0000000000a1"}');
insert into public.user_roles (user_id, role_code, unit_id) values
  ('a7000000-0000-0000-0000-000000000001', 'penyelenggara', '70000000-0000-0000-0000-0000000000a1');

create temporary table ids (name text primary key, id uuid) on commit drop;
grant all on ids to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a7000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
insert into ids (name, id)
select 'rapat', public.create_meeting(jsonb_build_object(
  'unit_id', '70000000-0000-0000-0000-0000000000a1', 'title', 'Rapat Uji 7', 'type', 'rutin',
  'security_class', 'terbuka', 'location', 'Ruang IGD',
  'start_at', now() + interval '4 days', 'end_at', now() + interval '4 days 1 hour',
  'agenda', jsonb_build_array(jsonb_build_object('title', 'Agenda satu')),
  'participants', jsonb_build_array(
    jsonb_build_object('user_id', 'a7000000-0000-0000-0000-000000000002', 'role', 'notulis'))));
select public.send_invitations(id) from ids where name = 'rapat';

select is((select status::text from public.meetings where id = (select id from ids where name = 'rapat')), 'terjadwal',
  'rapat masih terjadwal');
select ok((public.minutes_state((select id from ids where name = 'rapat')) ->> 'editable')::boolean,
  'penyelenggara dapat mengisi draf notulen sebelum rapat');
select lives_ok($$ select public.save_minutes((select id from ids where name = 'rapat'), '{"pembukaan":"Draf awal"}') $$,
  'draf notulen tersimpan saat rapat terjadwal');
select set_config('request.jwt.claims', '{"sub":"a7000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$ select public.save_minutes((select id from ids where name = 'rapat'), '{"pembukaan":"Draf notulis"}') $$,
  'notulis juga dapat menyiapkan draf');
select throws_ok($$ select public.submit_minutes((select id from ids where name = 'rapat'), 'v1') $$,
  null, null, 'notulen belum dapat diajukan sebelum rapat terlaksana');
reset role;

select * from finish();
rollback;
