"use server";

import { describeRpcError, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function requestAccount(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const text = (key: string) => String(formData.get(key) ?? "").trim();
  const unitId = text("unit_id");
  if (!text("full_name")) return { ok: false, message: "Nama lengkap wajib diisi." };
  if (!UUID.test(unitId)) return { ok: false, message: "Pilih unit kerja." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("request_account", {
    p_email: text("email"),
    p_full_name: text("full_name"),
    p_nip: text("nip") || null,
    p_jabatan: text("jabatan") || null,
    p_phone: text("phone") || null,
    p_unit_id: unitId,
    p_note: text("note") || null,
  });
  if (error) return { ok: false, message: describeRpcError(error) };
  // Pesan sama untuk email baru maupun yang sudah terdaftar, agar tidak membocorkan akun.
  return {
    ok: true,
    message:
      "Permohonan terkirim. Admin Pusat akan memeriksanya. Bila disetujui, Anda menerima email untuk mengatur kata sandi.",
  };
}
