"use server";

import { revalidatePath } from "next/cache";
import { describeRpcError, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";

const ID_RE = /^[0-9a-f-]{36}$/i;

export async function deleteAttachment(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const meetingId = String(formData.get("meeting_id") ?? "");
  const id = String(formData.get("id") ?? "");
  if (!ID_RE.test(meetingId) || !ID_RE.test(id)) return { ok: false, message: "Data tidak valid." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_attachment", { p_id: id });
  if (error) return { ok: false, message: describeRpcError(error) };
  revalidatePath(`/rapat/${meetingId}/berkas`);
  return { ok: true, message: "Berkas dihapus." };
}

export async function requestPhotoExemption(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const id = String(formData.get("meeting_id") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (!ID_RE.test(id)) return { ok: false, message: "Rapat tidak valid." };
  if (!reason) return { ok: false, message: "Tuliskan alasan." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_photo_exemption", { p_meeting: id, p_reason: reason.slice(0, 500) });
  if (error) return { ok: false, message: describeRpcError(error) };
  return { ok: true, message: "Permintaan dikirim ke Admin Pusat." };
}

export async function grantPhotoExemption(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const id = String(formData.get("meeting_id") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (!ID_RE.test(id)) return { ok: false, message: "Rapat tidak valid." };
  if (!reason) return { ok: false, message: "Tuliskan alasan pengecualian." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("grant_photo_exemption", { p_meeting: id, p_reason: reason.slice(0, 500) });
  if (error) return { ok: false, message: describeRpcError(error) };
  revalidatePath(`/rapat/${id}`);
  revalidatePath(`/rapat/${id}/berkas`);
  revalidatePath(`/rapat/${id}/notulen`);
  return { ok: true, message: "Pengecualian foto diberikan." };
}

/** Signed URL unduhan (5 menit) untuk satu berkas; izin dicek dan dicatat audit oleh Edge Function. */
export async function downloadUrl(id: string): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
  if (!ID_RE.test(id)) return { ok: false, message: "Berkas tidak valid." };
  const supabase = await createClient();
  const { data, error } = await supabase.functions.invoke("files", { body: { action: "urls", ids: [id], mode: "download" } });
  const url = (data as { urls?: Record<string, string> } | null)?.urls?.[id];
  if (error || !url) return { ok: false, message: "Berkas tidak dapat dibuka." };
  return { ok: true, url };
}
