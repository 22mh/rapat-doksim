"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import QRCode from "qrcode";
import { describeRpcError, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";

const ID_RE = /^[0-9a-f-]{36}$/i;
const STATUSES = ["hadir", "terlambat", "izin", "tidak_hadir"] as const;

function refresh(meetingId: string) {
  revalidatePath(`/rapat/${meetingId}`);
  revalidatePath(`/rapat/${meetingId}/absensi`);
}

export async function checkIn(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const id = String(formData.get("meeting_id") ?? "");
  if (!ID_RE.test(id)) return { ok: false, message: "Rapat tidak valid." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("check_in", { p_meeting: id });
  if (error) return { ok: false, message: describeRpcError(error) };
  refresh(id);
  return { ok: true, message: data?.status === "terlambat" ? "Tercatat hadir (terlambat)." : "Tercatat hadir." };
}

export async function requestExcuse(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const id = String(formData.get("meeting_id") ?? "");
  const note = String(formData.get("note") ?? "").trim();
  if (!ID_RE.test(id)) return { ok: false, message: "Rapat tidak valid." };
  if (!note) return { ok: false, message: "Tuliskan alasan izin." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_excuse", { p_meeting: id, p_note: note });
  if (error) return { ok: false, message: describeRpcError(error) };
  refresh(id);
  return { ok: true, message: "Izin tercatat." };
}

export async function recordAttendance(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const meetingId = String(formData.get("meeting_id") ?? "");
  const participantId = String(formData.get("participant_id") ?? "");
  const status = String(formData.get("status") ?? "");
  const note = String(formData.get("note") ?? "").trim();
  if (!ID_RE.test(meetingId) || !ID_RE.test(participantId)) return { ok: false, message: "Data tidak valid." };
  if (!(STATUSES as readonly string[]).includes(status)) return { ok: false, message: "Pilih status kehadiran." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("record_attendance", {
    p_participant: participantId,
    p_status: status,
    p_note: note || null,
  });
  if (error) return { ok: false, message: describeRpcError(error) };
  refresh(meetingId);
  return { ok: true, message: "Tersimpan." };
}

export async function closeAttendance(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const id = String(formData.get("meeting_id") ?? "");
  const chair = String(formData.get("chair_id") ?? "");
  if (!ID_RE.test(id)) return { ok: false, message: "Rapat tidak valid." };
  if (chair && !ID_RE.test(chair)) return { ok: false, message: "Pimpinan Rapat tidak valid." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("close_attendance", { p_meeting: id, p_chair: chair || null });
  if (error) {
    if (error.hint === "PILIH_PIMPINAN") {
      return { ok: false, message: "Ada beberapa kandidat Pimpinan Rapat yang setara. Pilih salah satu." };
    }
    return { ok: false, message: describeRpcError(error) };
  }
  refresh(id);
  revalidatePath("/rapat");
  return { ok: true, message: "Absensi ditutup. Rapat masuk tahap notulensi." };
}

export type NewLinkResult =
  | { ok: true; url: string; qrSvg: string; expiresAt: string }
  | { ok: false; message: string }
  | null;

async function appOrigin() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return process.env.APP_ORIGIN ?? `${proto}://${host}`;
}

export async function createLink(_prev: NewLinkResult, formData: FormData): Promise<NewLinkResult> {
  const id = String(formData.get("meeting_id") ?? "");
  const label = String(formData.get("label") ?? "").trim();
  const maxRaw = String(formData.get("max_uses") ?? "").trim();
  if (!ID_RE.test(id)) return { ok: false, message: "Rapat tidak valid." };
  const maxUses = maxRaw ? Number.parseInt(maxRaw, 10) : null;
  if (maxRaw && (!Number.isInteger(maxUses) || maxUses! < 1 || maxUses! > 1000)) {
    return { ok: false, message: "Batas pemakaian harus angka 1–1000." };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_attendance_token", {
    p_meeting: id,
    p_label: label || null,
    p_max_uses: maxUses,
  });
  if (error) return { ok: false, message: describeRpcError(error) };
  const result = data as { token: string; expires_at: string };
  const url = `${await appOrigin()}/hadir/${result.token}`;
  const qrSvg = await QRCode.toString(url, { type: "svg", errorCorrectionLevel: "M", margin: 1 });
  revalidatePath(`/rapat/${id}/absensi`);
  return { ok: true, url, qrSvg, expiresAt: result.expires_at };
}

export async function revokeLink(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const meetingId = String(formData.get("meeting_id") ?? "");
  const tokenId = String(formData.get("token_id") ?? "");
  if (!ID_RE.test(meetingId) || !ID_RE.test(tokenId)) return { ok: false, message: "Data tidak valid." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("revoke_attendance_token", { p_token_id: tokenId });
  if (error) return { ok: false, message: describeRpcError(error) };
  revalidatePath(`/rapat/${meetingId}/absensi`);
  return { ok: true, message: "Link dicabut." };
}

export async function sendPersonalLinks(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const id = String(formData.get("meeting_id") ?? "");
  if (!ID_RE.test(id)) return { ok: false, message: "Rapat tidak valid." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("send_external_attendance_links", { p_meeting: id });
  if (error) return { ok: false, message: describeRpcError(error) };
  try {
    await supabase.functions.invoke("notify-dispatch", { body: {} });
  } catch {
    // antrean tetap diproses job terjadwal
  }
  revalidatePath(`/rapat/${id}/absensi`);
  return {
    ok: true,
    message: data === 0 ? "Tidak ada peserta eksternal ber-email yang belum hadir." : `Link pribadi dikirim ke ${data} peserta eksternal.`,
  };
}
