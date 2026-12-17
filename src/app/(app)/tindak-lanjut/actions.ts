"use server";

import { revalidatePath } from "next/cache";
import { describeRpcError, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";

const ID_RE = /^[0-9a-f-]{36}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const STATUSES = ["terbuka", "proses", "selesai", "dibatalkan"] as const;

function optId(v: FormDataEntryValue | null) {
  const s = String(v ?? "");
  return ID_RE.test(s) ? s : null;
}

export async function saveActionItem(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const meetingId = optId(formData.get("meeting_id"));
  const id = optId(formData.get("id"));
  const title = String(formData.get("title") ?? "").trim();
  const due = String(formData.get("due_date") ?? "");
  if (!meetingId) return { ok: false, message: "Rapat tidak valid." };
  if (!title) return { ok: false, message: "Uraian tindak lanjut wajib diisi." };
  if (!DATE_RE.test(due)) return { ok: false, message: "Tenggat wajib diisi." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_action_item", {
    p_id: id,
    p_meeting: meetingId,
    p_title: title,
    p_detail: String(formData.get("detail") ?? "").trim() || null,
    p_agenda: optId(formData.get("agenda_item_id")),
    p_assignee: optId(formData.get("assignee_id")),
    p_assignee_unit: optId(formData.get("assignee_unit_id")),
    p_due: due,
  });
  if (error) return { ok: false, message: describeRpcError(error) };
  try {
    await supabase.functions.invoke("notify-dispatch", { body: {} });
  } catch {
    // diproses job terjadwal
  }
  revalidatePath(`/rapat/${meetingId}/tindak-lanjut`);
  revalidatePath("/tindak-lanjut");
  return { ok: true, message: id ? "Tindak lanjut diperbarui." : "Tindak lanjut ditambahkan." };
}

export async function updateProgress(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const id = optId(formData.get("id"));
  const status = String(formData.get("status") ?? "") as (typeof STATUSES)[number];
  const progress = Number(formData.get("progress") ?? 0);
  if (!id) return { ok: false, message: "Data tidak valid." };
  if (!STATUSES.includes(status)) return { ok: false, message: "Status tidak valid." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_action_progress", {
    p_id: id,
    p_status: status,
    p_progress: Number.isFinite(progress) ? Math.round(progress) : 0,
    p_note: String(formData.get("note") ?? "").trim() || null,
  });
  if (error) return { ok: false, message: describeRpcError(error) };
  revalidatePath("/tindak-lanjut");
  const meetingId = optId(formData.get("meeting_id"));
  if (meetingId) revalidatePath(`/rapat/${meetingId}/tindak-lanjut`);
  return { ok: true, message: "Progres disimpan." };
}
