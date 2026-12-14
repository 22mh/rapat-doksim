"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { describeRpcError, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";
import type { MeetingFormValues } from "./meeting-form-types";

export type Person = { id: string; full_name: string; jabatan: string | null; unit_name: string | null };

export async function searchPeople(query: string): Promise<Person[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const supabase = await createClient();
  const { data } = await supabase.rpc("search_people", { p_query: q, p_limit: 15 });
  return (data ?? []) as Person[];
}

export async function saveMeeting(meetingId: string | null, values: MeetingFormValues): Promise<ActionResult> {
  const supabase = await createClient();
  const payload = {
    unit_id: values.unit_id,
    title: values.title,
    type: values.type,
    security_class: values.security_class,
    location: values.location,
    online_link: values.online_link,
    description: values.description,
    start_at: `${values.date}T${values.start_time}:00+07:00`,
    end_at: `${values.date}T${values.end_time}:00+07:00`,
    agenda: values.agenda,
    co_unit_ids: values.co_unit_ids,
    participants: [
      ...values.internal.map((p) => ({ user_id: p.id, role: p.role })),
      ...values.external.map((p) => ({
        id: p.id ?? null,
        ext_name: p.name,
        ext_org: p.org,
        ext_position: p.position,
        ext_email: p.email,
        ext_phone: p.phone,
        role: p.role,
      })),
    ],
  };

  let id = meetingId;
  if (meetingId) {
    const { error } = await supabase.rpc("update_meeting", { p_id: meetingId, p: payload });
    if (error) return { ok: false, message: describeRpcError(error) };
  } else {
    const { data, error } = await supabase.rpc("create_meeting", { p: payload });
    if (error) return { ok: false, message: describeRpcError(error) };
    id = data as string;
  }
  revalidatePath("/rapat");
  redirect(`/rapat/${id}`);
}

async function flushEmailQueue() {
  // Kirim email yang baru diantrekan tanpa menunggu jadwal cron. Gagal di sini tidak fatal:
  // antrean tetap diproses oleh job terjadwal.
  try {
    const supabase = await createClient();
    await supabase.functions.invoke("notify-dispatch", { body: {} });
  } catch {
    // abaikan
  }
}

export async function sendInvitations(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const id = String(formData.get("meeting_id") ?? "");
  const resend = formData.get("resend") === "true";
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("send_invitations", { p_id: id, p_resend: resend });
  if (error) return { ok: false, message: describeRpcError(error) };
  await flushEmailQueue();
  revalidatePath(`/rapat/${id}`);
  revalidatePath(`/rapat/${id}/undangan`);
  return { ok: true, message: `Undangan ${resend ? "dikirim ulang" : "dikirim"} ke ${data} peserta.` };
}

export async function changeStatus(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const id = String(formData.get("meeting_id") ?? "");
  const status = String(formData.get("status") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_meeting_status", {
    p_id: id,
    p_status: status,
    p_reason: reason || null,
  });
  if (error) return { ok: false, message: describeRpcError(error) };
  await flushEmailQueue();
  revalidatePath(`/rapat/${id}`);
  return { ok: true, message: "Status rapat diperbarui dan peserta diberi tahu." };
}
