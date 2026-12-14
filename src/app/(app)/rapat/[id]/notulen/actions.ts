"use server";

import { revalidatePath } from "next/cache";
import { describeRpcError, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";
import type { MinutesContent } from "./types";

const ID_RE = /^[0-9a-f-]{36}$/i;

export type SaveResult = { ok: true; updatedAt: string } | { ok: false; message: string; conflict: boolean };

export async function saveMinutes(meetingId: string, content: MinutesContent, base: string | null): Promise<SaveResult> {
  if (!ID_RE.test(meetingId)) return { ok: false, message: "Rapat tidak valid.", conflict: false };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_minutes", { p_meeting: meetingId, p_content: content, p_base: base });
  if (error) return { ok: false, message: describeRpcError(error), conflict: error.hint === "KONFLIK" };
  return { ok: true, updatedAt: data as string };
}

export async function submitMinutes(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const id = String(formData.get("meeting_id") ?? "");
  const note = String(formData.get("note") ?? "").trim();
  if (!ID_RE.test(id)) return { ok: false, message: "Rapat tidak valid." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("submit_minutes", { p_meeting: id, p_note: note || null });
  if (error) return { ok: false, message: describeRpcError(error) };
  try {
    await supabase.functions.invoke("notify-dispatch", { body: {} });
  } catch {
    // antrean email tetap diproses job terjadwal
  }
  revalidatePath(`/rapat/${id}`);
  revalidatePath(`/rapat/${id}/notulen`);
  return { ok: true, message: `Notulen versi ${data} diajukan ke Pimpinan Rapat.` };
}

export async function withdrawMinutes(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const id = String(formData.get("meeting_id") ?? "");
  if (!ID_RE.test(id)) return { ok: false, message: "Rapat tidak valid." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("withdraw_minutes", { p_meeting: id });
  if (error) return { ok: false, message: describeRpcError(error) };
  revalidatePath(`/rapat/${id}`);
  revalidatePath(`/rapat/${id}/notulen`);
  return { ok: true, message: "Pengajuan ditarik. Notulen dapat diperbaiki." };
}

export async function requestMinutesAccess(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const id = String(formData.get("meeting_id") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (!ID_RE.test(id)) return { ok: false, message: "Rapat tidak valid." };
  if (!reason) return { ok: false, message: "Tuliskan alasan permintaan akses." };
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims?.sub;
  if (!uid) return { ok: false, message: "Sesi berakhir. Silakan masuk kembali." };
  const { error } = await supabase.from("access_permissions").insert({
    meeting_id: id,
    grantee_user_id: uid,
    requested_by: uid,
    scope: "lihat_notulen",
    reason: reason.slice(0, 500),
  });
  if (error) return { ok: false, message: describeRpcError(error) };
  revalidatePath(`/rapat/${id}/notulen`);
  return { ok: true, message: "Permintaan akses dikirim ke Admin Pusat." };
}
