# Dokumentasi Rapat

Aplikasi web manajemen dan dokumentasi rapat untuk institusi kesehatan/pemerintahan: jadwal, undangan, absensi, notulen, pengesahan pimpinan, distribusi, arsip, tindak lanjut, dashboard, dan pelaporan.

- **Frontend:** Next.js 16 (App Router) + Tailwind CSS 4, deploy di Netlify
- **Backend:** Supabase (Auth, Postgres + RLS, Storage, Edge Functions, pg_cron)

Rancangan lengkap (arsitektur, ERD, matriks RBAC/RLS, daftar halaman, rencana modul) ada di dokumen *Rancangan Fase 1* proyek.

## Status modul

| Modul | Isi | Status |
| --- | --- | --- |
| 1. Fondasi | Unit, profil, peran, helper RLS, audit log berantai hash, login + MFA, manajemen unit/pengguna, halaman audit | Selesai |
| 2. Rapat dan undangan | Penomoran otomatis, wizard buat/ubah, daftar + kalender, detail, undangan, notifikasi in-app + email, tunda/batal, pengingat H-1 | Selesai |
| 3. Absensi | Tombol hadir, izin, catat manual, link/QR bertoken + link pribadi via email untuk peserta eksternal, tutup absensi (manual + otomatis), penetapan Pimpinan Rapat | Selesai |
| 4. Notulen, lampiran, foto | Editor per agenda dengan simpan otomatis, versi, pengajuan ke Pimpinan Rapat, berkas via signed URL, foto wajib + pengecualian, kelengkapan | Selesai |
| 5. Pengesahan dan e-sign | Approval, PDF final, hash, adapter e-sign | Berikutnya |
| 6. Tindak lanjut dan AI | Papan tindak lanjut, AI via Edge Function, berita acara | |
| 7. Dashboard, laporan, ekspor | Agregat, ekspor PDF/DOCX/XLSX/PPTX, izin akses | |
| 8. Retensi dan operasi | Pemusnahan empat mata, backup, uji restore, dokumentasi | |

## Struktur

```
src/
  app/
    (app)/            halaman setelah masuk (dashboard, admin)
    masuk/            login, MFA, lupa kata sandi
    auth/             konfirmasi tautan email, atur kata sandi, keluar
    hadir/[token]/    form absensi publik peserta eksternal (tanpa login)
  components/         komponen UI bersama
  lib/                klien Supabase, akses/peran, utilitas
  proxy.ts            penyegaran sesi + pengalihan tamu ke /masuk
supabase/
  migrations/         skema SQL + RLS (sumber kebenaran izin)
  tests/database/     tes pgTAP (RLS, MFA admin, audit)
  functions/          Edge Functions (Deno)
  templates/          template email Auth berbahasa Indonesia
  seed.sql            contoh hierarki unit
```

## Prinsip keamanan

- **RLS adalah penjaga utama.** UI hanya menyembunyikan menu; setiap query ditolak database bila pengguna tidak berhak.
- **Admin Pusat dan SIMRS wajib MFA.** Fungsi `private.is_admin()` hanya bernilai benar pada sesi `aal2`.
- **Unit induk** mencakup seluruh unit di bawahnya (`units.path`), sesuai keputusan akses.
- **Audit log append-only** di skema `audit`: tidak dapat diubah/dihapus (trigger), dan setiap baris memuat hash baris sebelumnya. `verify_audit_chain()` mendeteksi manipulasi langsung di database.
- **Service role hanya di Edge Function**, tidak pernah di Next.js/klien. Next.js hanya memakai publishable key.
- Pendaftaran publik dimatikan; akun dibuat lewat undangan Admin Pusat.

## Pengembangan lokal

Prasyarat: Node 22, [Supabase CLI](https://supabase.com/docs/guides/local-development), Docker.

```bash
npm install
supabase start                 # Postgres, Auth, Studio lokal; menjalankan migrasi + seed
cp .env.example .env.local     # isi dengan URL dan publishable key dari `supabase status`
npm run dev                    # http://localhost:3000
supabase functions serve       # Edge Functions lokal
```

Email undangan lokal dapat dilihat di Inbucket/Mailpit (`supabase status` menampilkan alamatnya).

### Tes

```bash
npm run lint && npm run typecheck && npm run build
supabase test db               # tes pgTAP (butuh `supabase start`)
```

Tanpa Docker, tes database dapat dijalankan pada Postgres 16+ polos yang memiliki ekstensi pgTAP:

```bash
PGHOST=/tmp PGPORT=5432 PGUSER=postgres npm run test:db:local
```

Skrip ini memuat stub minimal objek Supabase (`supabase/local-test/supabase_stub.sql`), lalu migrasi, lalu tes.

## Deployment

### 1. Supabase

1. Buat proyek Supabase (disarankan paket Pro untuk PITR dan backup harian; pilih wilayah sesuai kebijakan lokasi data).
2. Hubungkan dan jalankan migrasi:
   ```bash
   supabase link --project-ref <ref>
   supabase db push
   ```
3. Deploy Edge Functions dan atur secret:
   ```bash
   supabase functions deploy admin-users
   supabase functions deploy notify-dispatch --no-verify-jwt
   supabase functions deploy attendance-public --no-verify-jwt
   supabase functions deploy files
   supabase secrets set APP_ORIGIN=https://<domain-aplikasi>
   # Email notifikasi (undangan, pengingat). "log" = tidak mengirim, hanya mencatat.
   supabase secrets set EMAIL_PROVIDER=resend RESEND_API_KEY=<kunci> EMAIL_FROM="Dokumentasi Rapat <rapat@domain>"
   # Secret acak >= 32 karakter untuk job terjadwal pengirim email
   supabase secrets set CRON_SECRET=$(openssl rand -hex 32)
   ```
4. Di dashboard **Authentication**:
   - *Sign In / Providers*: matikan **Allow new users to sign up**; panjang kata sandi minimal 12.
   - *Multi-Factor*: aktifkan **TOTP**.
   - *URL Configuration*: isi **Site URL** dengan domain aplikasi dan tambahkan `https://<domain-aplikasi>/**` ke Redirect URLs.
   - *Email Templates*: salin isi `supabase/templates/invite.html` ke template **Invite user** dan `recovery.html` ke **Reset password**, dan `magic_link.html` ke **Magic link** (tautan memakai `token_hash` agar bekerja dengan sesi server).
   - *SMTP Settings*: isi SMTP institusi atau penyedia email (wajib untuk produksi).
5. Jadwalkan pengirim email tiap 5 menit (Database > Extensions: aktifkan `pg_net`), di SQL Editor:
   ```sql
   select vault.create_secret('https://<ref>.supabase.co/functions/v1/notify-dispatch', 'notify_dispatch_url');
   select vault.create_secret('<nilai CRON_SECRET>', 'cron_secret');
   select cron.schedule('kirim-email-notifikasi', '*/5 * * * *', $$
     select net.http_post(
       url := (select decrypted_secret from vault.decrypted_secrets where name = 'notify_dispatch_url'),
       headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
       body := '{}'::jsonb)
   $$);
   ```
   Pengingat rapat H-1 (07.00 WIB) dijadwalkan otomatis oleh migrasi bila `pg_cron` tersedia.
6. (Opsional) Isi contoh unit: jalankan `supabase/seed.sql` di SQL Editor.

### 2. Admin Pusat pertama

Admin pertama dibuat manual satu kali:

1. Dashboard Supabase > Authentication > Users > **Invite user** dengan email admin.
2. Di SQL Editor:
   ```sql
   update public.profiles
      set full_name = 'Nama Admin Pusat',
          unit_id = (select id from public.units where code = 'DIR')
    where lower(email) = 'admin@contoh.go.id';

   insert into public.user_roles (user_id, role_code, granted_by)
   select id, 'admin_pusat', id from public.profiles where lower(email) = 'admin@contoh.go.id';
   ```
3. Admin membuka tautan undangan, mengatur kata sandi, lalu saat masuk diminta mendaftarkan aplikasi autentikator (MFA). Pengguna berikutnya diundang dari halaman **Administrasi > Pengguna dan peran**.

### 3. Netlify

1. Import repositori ini di Netlify (runtime Next.js terdeteksi otomatis; konfigurasi ada di `netlify.toml`).
2. Environment variables: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
3. Deploy, lalu pastikan domain sama dengan Site URL di Supabase dan `APP_ORIGIN`.

## Kontribusi

- Setiap perubahan skema lewat file migrasi baru di `supabase/migrations/` beserta tes pgTAP.
- Teks antarmuka berbahasa Indonesia.
- CI (`.github/workflows/ci.yml`) menjalankan lint, typecheck, build, tes database, dan `deno check` Edge Functions.

## Absensi (modul 3)

- **Jendela absensi** diatur di `app_settings.attendance_window` (bawaan: dibuka 120 menit sebelum mulai, ditutup otomatis 120 menit setelah selesai, terlambat bila lewat 15 menit dari jam mulai).
- **Peserta eksternal** hanya memakai `/hadir/{token}`. Token 256-bit, database hanya menyimpan hash SHA-256, token asli ditampilkan sekali saat dibuat. Halaman publik hanya menampilkan judul, waktu, dan tempat rapat, dan hanya dapat menulis absensi lewat Edge Function `attendance-public` (dengan batas laju per IP).
- **Penetapan Pimpinan Rapat** saat absensi ditutup: (1) peserta hadir yang ditandai *Pimpinan Rapat* di wizard; (2) bila tidak ada, peserta hadir dari unit berlevel tertinggi; (3) bila masih lebih dari satu, penyelenggara memilih.
- **Penutupan otomatis** berjalan tiap 15 menit lewat pg_cron (`tutup-absensi-otomatis`). Bila pimpinan tidak dapat ditetapkan otomatis, penyelenggara dan notulis mendapat notifikasi untuk menutup secara manual.
- Tanda tangan peserta eksternal sementara disimpan sebagai PNG di kolom `attendance.signature_data` (maks ±150 KB) dan akan dipindah ke Storage privat pada modul 4.

## Notulen dan berkas (modul 4)

- **Hak baca notulen** (`private.can_view_minutes`): Admin Pusat, inti rapat (penyelenggara, notulis, pimpinan), anggota unit induk penyelenggara (termasuk notulen rahasia), dan untuk notulen terbuka juga anggota unit penyelenggara serta peserta dari unit mana pun. Pengguna lain dapat meminta izin `lihat_notulen` yang diputuskan Admin Pusat (halaman persetujuan izin ada di modul 7).
- **Simpan otomatis** tiap 2 detik setelah berhenti mengetik, dengan pengecekan versi agar dua orang tidak saling menimpa. Audit log mencatat hash isi, bukan isi penuh; isi lengkap tersimpan sebagai versi setiap kali diajukan (`minutes_versions`, tidak dapat diubah).
- **Berkas** ada di bucket privat `dokumen-rapat` (`{meeting_id}/{jenis}/{id}`) tanpa policy untuk klien. Edge Function `files` menerbitkan signed upload URL setelah izin dicek, lalu memverifikasi isi berkas (tanda tangan biner, bukan sekadar ekstensi), menghitung SHA-256, dan menerbitkan signed URL unduhan 5 menit yang dicatat di audit (`view`/`download`).
- **Foto wajib**: notulen tidak dapat diajukan tanpa minimal satu foto, kecuali Admin Pusat (dengan MFA) memberi pengecualian beralasan.

