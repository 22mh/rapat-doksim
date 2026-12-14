"use server";

import type { ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";

export async function verifyChain(): Promise<ActionResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("verify_audit_chain");
  if (error) return { ok: false, message: "Verifikasi gagal dijalankan atau Anda tidak berwenang." };
  const row = (data as { checked: number; first_broken_id: number | null }[])[0];
  if (!row) return { ok: true, message: "Audit log masih kosong." };
  return row.first_broken_id === null
    ? { ok: true, message: `Rantai utuh: ${row.checked} entri terverifikasi.` }
    : {
        ok: false,
        message: `Rantai RUSAK mulai entri #${row.first_broken_id}. Laporkan ke tim keamanan informasi.`,
      };
}
