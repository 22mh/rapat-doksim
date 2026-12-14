-- Data contoh hierarki unit untuk pengembangan lokal (`supabase db reset`).
-- Pengguna dibuat lewat halaman Admin > Pengguna atau dashboard Supabase (lihat README).
insert into public.units (id, level, code, name) values
  ('10000000-0000-0000-0000-000000000001', 'direksi', 'DIR', 'Direksi');

insert into public.units (id, parent_id, level, code, name) values
  ('10000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-000000000001', 'komite', 'KOMED', 'Komite Medik'),
  ('10000000-0000-0000-0000-000000000011', '10000000-0000-0000-0000-000000000001', 'komite', 'PPI', 'Komite Pencegahan dan Pengendalian Infeksi'),
  ('10000000-0000-0000-0000-000000000020', '10000000-0000-0000-0000-000000000001', 'bagian_bidang', 'YANMED', 'Bidang Pelayanan Medik'),
  ('10000000-0000-0000-0000-000000000021', '10000000-0000-0000-0000-000000000001', 'bagian_bidang', 'KEP', 'Bidang Keperawatan'),
  ('10000000-0000-0000-0000-000000000022', '10000000-0000-0000-0000-000000000001', 'bagian_bidang', 'UMUM', 'Bagian Umum dan Kepegawaian');

insert into public.units (id, parent_id, level, code, name) values
  ('10000000-0000-0000-0000-000000000030', '10000000-0000-0000-0000-000000000020', 'instalasi', 'IGD', 'Instalasi Gawat Darurat'),
  ('10000000-0000-0000-0000-000000000031', '10000000-0000-0000-0000-000000000020', 'instalasi', 'IRNA', 'Instalasi Rawat Inap'),
  ('10000000-0000-0000-0000-000000000032', '10000000-0000-0000-0000-000000000022', 'instalasi', 'SIMRS', 'Instalasi SIMRS');

insert into public.units (id, parent_id, level, code, name) values
  ('10000000-0000-0000-0000-000000000040', '10000000-0000-0000-0000-000000000031', 'unit_kerja', 'IRNA-MAWAR', 'Ruang Rawat Inap Mawar'),
  ('10000000-0000-0000-0000-000000000041', '10000000-0000-0000-0000-000000000031', 'unit_kerja', 'IRNA-MELATI', 'Ruang Rawat Inap Melati');
