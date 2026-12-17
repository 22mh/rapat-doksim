"use server";

import { revalidatePath } from "next/cache";
import { describeRpcError, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";

const ID_RE = /^[0-9a-f-]{36}$/i;

/** Catat audit cetak sebelum dialog cetak dibuka. */
export async function logPrint(meetingId: string): Promise<boolean> {
  if (!ID_RE.test(meetingId)) return false;
  const supabase = await createClient();
  const { error } = await supabase.rpc("final_document", { p_meeting: meetingId, p_mode: "print" });
  return !error;
}

export async function archiveMeeting(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const id = String(formData.get("meeting_id") ?? "");
  if (!ID_RE.test(id)) return { ok: false, message: "Rapat tidak valid." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("archive_meeting", { p_meeting: id });
  if (error) return { ok: false, message: describeRpcError(error) };
  revalidatePath(`/rapat/${id}`);
  revalidatePath("/arsip");
  return { ok: true, message: "Rapat diarsipkan. Masa retensi 10 tahun berjalan." };
}
