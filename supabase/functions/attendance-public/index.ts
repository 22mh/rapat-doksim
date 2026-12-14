// Edge Function: absensi publik untuk peserta eksternal (tanpa akun).
// Dipanggil dari halaman /hadir/{token}. Tidak memerlukan JWT; satu-satunya kunci adalah
// token di URL, yang divalidasi database (hash, masa berlaku, kuota, status rapat).
// Fungsi ini TIDAK pernah mengembalikan data rapat selain judul, waktu, dan tempat.
import { adminClient } from "../_shared/clients.ts";
import { corsHeaders, json } from "../_shared/http.ts";

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const MAX_SIGNATURE = 200_000;

// Kode galat dari database yang aman diteruskan ke klien.
const KNOWN = new Set([
  "TOKEN_TIDAK_VALID", "TOKEN_DICABUT", "TOKEN_BELUM_BERLAKU", "TOKEN_KEDALUWARSA", "TOKEN_HABIS",
  "ABSENSI_DITUTUP", "TANDA_TANGAN_WAJIB", "NAMA_WAJIB", "INSTANSI_WAJIB", "EMAIL_TIDAK_VALID",
  "ISIAN_TERLALU_PANJANG", "SUDAH_HADIR",
]);

const err = (code: string, status = 400) => json({ error: code }, status);

function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return (fwd || req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || "-").slice(0, 64);
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return err("METODE_TIDAK_DIDUKUNG", 405);

  const length = Number(req.headers.get("content-length") ?? "0");
  if (length > MAX_SIGNATURE + 10_000) return err("ISIAN_TERLALU_PANJANG", 413);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return err("PERMINTAAN_TIDAK_VALID");
  }

  const action = body.action;
  const token = typeof body.token === "string" ? body.token : "";
  if (!TOKEN_RE.test(token)) return err("TOKEN_TIDAK_VALID", 404);
  if (action !== "info" && action !== "submit") return err("PERMINTAAN_TIDAK_VALID");

  const admin = adminClient();
  const ip = clientIp(req);

  // Batas laju dicatat di transaksi tersendiri agar tetap terhitung walau permintaan gagal.
  const [max, windowSec] = action === "info" ? [60, 600] : [20, 600];
  const { data: allowed, error: rateError } = await admin.rpc("public_rate_check", {
    p_bucket: `${action}:${ip}`,
    p_max: max,
    p_window_seconds: windowSec,
  });
  if (rateError) {
    console.error(rateError);
    return err("GANGGUAN", 500);
  }
  if (!allowed) return err("TERLALU_SERING", 429);

  const { data, error } = action === "info"
    ? await admin.rpc("public_attendance_info", { p_token: token, p_ip: ip })
    : await admin.rpc("public_attendance_submit", {
      p_token: token,
      p: {
        name: str(body.name, 150),
        org: str(body.org, 200),
        position: str(body.position, 150),
        email: str(body.email, 200),
        phone: str(body.phone, 30),
        signature: typeof body.signature === "string" && body.signature.length <= MAX_SIGNATURE
          ? body.signature
          : "",
      },
      p_ip: ip,
      p_ua: (req.headers.get("user-agent") ?? "").slice(0, 400),
    });

  if (error) {
    const code = KNOWN.has(error.message) ? error.message : null;
    if (!code) {
      console.error(error);
      return err("GANGGUAN", 500);
    }
    const status = code.startsWith("TOKEN_") || code === "ABSENSI_DITUTUP" ? 410 : 400;
    return err(code, code === "TOKEN_TIDAK_VALID" ? 404 : status);
  }
  return json(data);
});
