"use server";

import { revalidatePath } from "next/cache";
import { describeRpcError, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";

const ID_RE = /^[0-9a-f-]{36}$/i;

async function dispatchEmail(supabase: Awaited<ReturnType<typeof createClient>>) {
  try {
    await supabase.functions.invoke("notify-dispatch", { body: {} });
  } catch {
    // antrean email tetap diproses job terjadwal
  }
}

export async function decideMinutes(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const id = String(formData.get("meeting_id") ?? "");
  const decision = String(formData.get("decision") ?? "");
  const note = String(formData.get("note") ?? "").trim();
  if (!ID_RE.test(id)) return { ok: false, message: "Rapat tidak valid." };
  const supabase = await createClient();
  if (decision === "sahkan") {
    const { error } = await supabase.rpc("approve_minutes", { p_meeting: id, p_note: note || null });
    if (error) return { ok: false, message: describeRpcError(error) };
  } else if (decision === "kembalikan") {
    if (!note) return { ok: false, message: "Tuliskan catatan perbaikan untuk notulis." };
    const { error } = await supabase.rpc("return_minutes", { p_meeting: id, p_note: note });
    if (error) return { ok: false, message: describeRpcError(error) };
  } else {
    return { ok: false, message: "Pilih keputusan." };
  }
  await dispatchEmail(supabase);
  revalidatePath("/persetujuan");
  revalidatePath(`/rapat/${id}`);
  revalidatePath(`/rapat/${id}/notulen`);
  return {
    ok: true,
    message:
      decision === "sahkan"
        ? "Notulen disahkan dan dibagikan ke peserta internal."
        : "Notulen dikembalikan ke notulis untuk diperbaiki.",
  };
}
