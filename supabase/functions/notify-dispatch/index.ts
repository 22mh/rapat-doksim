// Edge Function: kirim antrean notifikasi email.
// Dipanggil oleh aplikasi setelah mengantrekan undangan (JWT pengguna) dan oleh pg_cron
// (header x-cron-secret = secret CRON_SECRET). Pemanggil tidak dapat memilih penerima:
// fungsi hanya memproses antrean yang sudah dibuat database.
import { adminClient, userClient } from "../_shared/clients.ts";
import { createEmailSender, renderNotificationEmail } from "../_shared/email.ts";
import { corsHeaders, fail, json } from "../_shared/http.ts";

const APP_ORIGIN = Deno.env.get("APP_ORIGIN") ?? "";
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";
const BATCH = 50;

type Notification = { id: string; email: string; title: string; body: string; link: string | null };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return fail("Metode tidak didukung", 405);

  // Wajib pengguna yang masuk, atau job pg_cron dengan secret bersama.
  const cronOk = CRON_SECRET.length >= 32 && req.headers.get("x-cron-secret") === CRON_SECRET;
  if (!cronOk) {
    const { data: claims } = await userClient(req).auth.getClaims();
    if (claims?.claims?.role !== "authenticated") return fail("Belum masuk", 401);
  }

  const admin = adminClient();
  let sender;
  try {
    sender = createEmailSender();
  } catch (e) {
    console.error(e);
    return fail("Penyedia email belum dikonfigurasi", 500);
  }

  const { data, error } = await admin.rpc("claim_email_notifications", { p_limit: BATCH });
  if (error) {
    console.error(error);
    return fail("Gagal mengambil antrean", 500);
  }

  let sent = 0;
  let failed = 0;
  for (const n of (data ?? []) as Notification[]) {
    try {
      await sender.send({ to: n.email, ...renderNotificationEmail(n, APP_ORIGIN) });
      await admin.rpc("complete_email_notification", { p_id: n.id, p_ok: true });
      sent++;
    } catch (e) {
      failed++;
      await admin.rpc("complete_email_notification", {
        p_id: n.id,
        p_ok: false,
        p_error: e instanceof Error ? e.message : String(e),
      });
    }
  }

  return json({ sent, failed });
});
