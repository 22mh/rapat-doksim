"use server";

import { revalidatePath } from "next/cache";
import { describeRpcError, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";

const ID_RE = /^[0-9a-f-]{36}$/i;

async function dispatchEmail(supabase: Awaited<ReturnType<typeof createClient>>) {
  try {
    await supabase.functions.invoke("notify-dispatch", { body: {} });
  } catch {
    // diproses job terjadwal
  }
}

export async function decideAccess(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const id = String(formData.get("id") ?? "");
  const approve = formData.get("decision") === "setuju";
  const note = String(formData.get("note") ?? "").trim();
  const days = Number(formData.get("days") ?? 30);
  if (!ID_RE.test(id)) return { ok: false, message: "Data tidak valid." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_access", {
    p_id: id,
    p_approve: approve,
    p_note: note || null,
    p_days: Number.isFinite(days) ? Math.max(0, Math.round(days)) : 30,
  });
  if (error) return { ok: false, message: describeRpcError(error) };
  await dispatchEmail(supabase);
  revalidatePath("/arsip/izin");
  return { ok: true, message: approve ? "Izin disetujui." : "Permintaan ditolak." };
}

export async function revokeAccess(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const id = String(formData.get("id") ?? "");
  if (!ID_RE.test(id)) return { ok: false, message: "Data tidak valid." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("revoke_access", { p_id: id, p_note: String(formData.get("note") ?? "") || null });
  if (error) return { ok: false, message: describeRpcError(error) };
  revalidatePath("/arsip/izin");
  return { ok: true, message: "Izin dicabut." };
}

export async function requestDestruction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const id = String(formData.get("meeting_id") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (!ID_RE.test(id)) return { ok: false, message: "Rapat tidak valid." };
  if (!reason) return { ok: false, message: "Alasan wajib diisi." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_destruction", { p_meeting: id, p_reason: reason });
  if (error) return { ok: false, message: describeRpcError(error) };
  revalidatePath("/arsip/pemusnahan");
  return { ok: true, message: "Usulan pemusnahan dikirim. Menunggu persetujuan Admin Pusat lain." };
}

export async function decideDestruction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const id = String(formData.get("id") ?? "");
  const approve = formData.get("decision") === "setuju";
  const note = String(formData.get("note") ?? "").trim();
  if (!ID_RE.test(id)) return { ok: false, message: "Data tidak valid." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_destruction", { p_id: id, p_approve: approve, p_note: note || null });
  if (error) return { ok: false, message: describeRpcError(error) };
  revalidatePath("/arsip/pemusnahan");
  revalidatePath("/arsip");
  return { ok: true, message: approve ? "Pemusnahan disetujui; arsip dihapus dari tampilan." : "Usulan ditolak." };
}
