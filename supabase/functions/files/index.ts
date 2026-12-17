// Edge Function: berkas rapat di Storage privat "dokumen-rapat".
//   prepare  -> cek izin di DB (atas nama pengguna), terbitkan signed upload URL
//   complete -> unduh objek, cocokkan isi dengan jenis MIME, hitung SHA-256, aktifkan
//   urls     -> cek izin + catat audit per berkas (atas nama pengguna), terbitkan signed URL 5 menit
// Klien tidak pernah mendapat akses langsung ke bucket.
import { adminClient, callerClaims, userClient } from "../_shared/clients.ts";
import { corsHeaders, fail, json } from "../_shared/http.ts";

const BUCKET = "dokumen-rapat";
const SIGNED_URL_TTL = 300;
const ID_RE = /^[0-9a-f-]{36}$/i;

const OOXML: Record<string, string> = {
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "word/",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xl/",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "ppt/",
};

/** Tentukan MIME dari isi berkas (bukan dari nama/klaim klien). */
function sniffMime(bytes: Uint8Array, declared: string): string | null {
  const ascii = (start: number, len: number) => String.fromCharCode(...bytes.subarray(start, start + len));
  if (ascii(0, 5) === "%PDF-") return "application/pdf";
  if (bytes[0] === 0x89 && ascii(1, 3) === "PNG") return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") return "image/webp";
  if (ascii(0, 4) === "PK\u0003\u0004" && OOXML[declared]) {
    // Nama entri ZIP tersimpan sebagai teks; cukup cari folder khas tiap format Office.
    const text = new TextDecoder("latin1").decode(bytes);
    if (text.includes("[Content_Types].xml") && text.includes(OOXML[declared])) return declared;
  }
  return null;
}

async function sha256Hex(buffer: ArrayBuffer) {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return fail("Metode tidak didukung", 405);

  const user = userClient(req);
  const claims = await callerClaims(req);
  const userId = claims?.sub as string | undefined;
  if (!userId || claims?.role !== "authenticated") return fail("Belum masuk", 401);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fail("Permintaan tidak valid");
  }
  const admin = adminClient();
  const storage = admin.storage.from(BUCKET);

  switch (body.action) {
    case "prepare": {
      const { data, error } = await user.rpc("prepare_upload", {
        p_meeting: body.meeting_id,
        p_kind: body.kind,
        p_file_name: typeof body.file_name === "string" ? body.file_name.slice(0, 200) : "",
        p_mime: body.mime,
        p_size: body.size,
        p_caption: typeof body.caption === "string" ? body.caption.slice(0, 300) : null,
      });
      if (error) return fail(error.message, error.code === "42501" ? 403 : 400);
      const { id, path } = data as { id: string; path: string };
      const { data: signed, error: signError } = await storage.createSignedUploadUrl(path);
      if (signError) {
        console.error(signError);
        return fail("Gagal menyiapkan unggahan", 500);
      }
      return json({ id, path, token: signed.token });
    }

    case "complete": {
      const id = String(body.id ?? "");
      if (!ID_RE.test(id)) return fail("Berkas tidak valid");
      const { data: row } = await admin
        .from("attachments")
        .select("id, storage_path, mime, status, uploaded_by")
        .eq("id", id)
        .maybeSingle();
      if (!row || row.status !== "menunggu" || row.uploaded_by !== userId) return fail("Unggahan tidak ditemukan", 404);

      const { data: blob, error: dlError } = await storage.download(row.storage_path);
      if (dlError || !blob) return fail("Berkas belum terunggah", 400);
      const buffer = await blob.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const detected = sniffMime(bytes, row.mime);
      const { error } = await admin.rpc("complete_upload", {
        p_id: id,
        p_user: userId,
        p_sha256: await sha256Hex(buffer),
        p_size: bytes.byteLength,
        p_mime: detected,
      });
      if (error) {
        await storage.remove([row.storage_path]);
        return fail(
          error.code === "23514" ? "Isi berkas tidak sesuai jenisnya atau melebihi batas ukuran" : "Gagal menyimpan berkas",
          400,
        );
      }
      return json({ ok: true });
    }

    case "urls": {
      const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === "string" && ID_RE.test(x)) : [];
      const mode = body.mode === "view" ? "view" : "download";
      if (ids.length === 0 || ids.length > 50) return fail("Daftar berkas tidak valid");
      const result: Record<string, string> = {};
      for (const id of ids) {
        const { data, error } = await user.rpc("authorize_file", { p_id: id, p_mode: mode });
        if (error) continue;
        const info = data as { path: string; file_name: string };
        const { data: signed } = await storage.createSignedUrl(
          info.path,
          SIGNED_URL_TTL,
          mode === "download" ? { download: info.file_name } : undefined,
        );
        if (signed?.signedUrl) result[id] = signed.signedUrl;
      }
      return json({ urls: result, expires_in: SIGNED_URL_TTL });
    }

    default:
      return fail("Aksi tidak dikenal");
  }
});
