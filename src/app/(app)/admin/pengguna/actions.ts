"use server";

import { revalidatePath } from "next/cache";
import { describeDbError, describeRpcError, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";

const ROLES = new Set(["admin_pusat", "simrs", "penyelenggara", "notulis", "pimpinan_rapat", "peserta"]);
const GLOBAL = new Set(["admin_pusat", "simrs"]);

type InvokeResult = { ok: true; message: string; data: Record<string, unknown> | null } | { ok: false; message: string };

const LINK_ONLY_MESSAGE =
  "Akun dibuat, tetapi email undangan tertahan batas kirim. Kirim tautan di bawah ke pengguna (mis. lewat WhatsApp) agar ia mengatur kata sandi.";

async function invokeAdminUsers(body: Record<string, unknown>): Promise<InvokeResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.functions.invoke("admin-users", { body });
  if (error) {
    let message = "Permintaan gagal.";
    try {
      const ctx = (error as { context?: Response }).context;
      const payload = ctx ? await ctx.json() : null;
      if (payload?.error) message = payload.error;
    } catch {
      // abaikan, pakai pesan umum
    }
    return { ok: false, message };
  }
  const payload = (data ?? null) as Record<string, unknown> | null;
  return { ok: true, message: String(payload?.message ?? "Berhasil."), data: payload };
}

export async function inviteUser(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const role = String(formData.get("role") ?? "");
  const unitId = String(formData.get("unit_id") ?? "") || null;
  const result = await invokeAdminUsers({
    action: "invite",
    email: String(formData.get("email") ?? ""),
    full_name: String(formData.get("full_name") ?? ""),
    nip: String(formData.get("nip") ?? ""),
    jabatan: String(formData.get("jabatan") ?? ""),
    unit_id: unitId,
    roles: ROLES.has(role) ? [{ role, unit_id: GLOBAL.has(role) ? null : unitId }] : [],
  });
  if (result.ok) {
    revalidatePath("/admin/pengguna");
    const link = (result.data?.invite_link as string | null | undefined) ?? null;
    return link
      ? { ok: true, message: LINK_ONLY_MESSAGE, link }
      : { ok: true, message: "Undangan akun terkirim ke email pengguna." };
  }
  return result;
}

/** Setujui permohonan "Daftar akun": buat akun lewat undangan email, lalu tandai disetujui. */
export async function approveAccountRequest(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const id = String(formData.get("request_id") ?? "");
  const role = String(formData.get("role") ?? "");
  const unitId = String(formData.get("unit_id") ?? "") || null;
  if (!unitId) return { ok: false, message: "Pilih unit untuk pengguna ini." };

  const supabase = await createClient();
  const { data: req, error: reqError } = await supabase
    .from("account_requests")
    .select("id, email, full_name, nip, jabatan, phone, status")
    .eq("id", id)
    .maybeSingle();
  if (reqError || !req) return { ok: false, message: describeDbError(reqError ?? { code: "PGRST116" }) };
  if (req.status !== "menunggu") return { ok: false, message: "Permohonan sudah diputuskan." };

  const invited = await invokeAdminUsers({
    action: "invite",
    email: req.email,
    full_name: req.full_name,
    nip: req.nip ?? "",
    jabatan: req.jabatan ?? "",
    unit_id: unitId,
    roles: ROLES.has(role) ? [{ role, unit_id: GLOBAL.has(role) ? null : unitId }] : [],
  });
  if (!invited.ok) return invited;
  const userId = String(invited.data?.user_id ?? "");

  if (req.phone) await supabase.from("profiles").update({ phone: req.phone }).eq("id", userId);

  const { error } = await supabase.rpc("decide_account_request", {
    p_id: id,
    p_approve: true,
    p_note: String(formData.get("note") ?? "").trim() || null,
    p_user_id: userId,
  });
  revalidatePath("/admin/pengguna");
  const link = (invited.data?.invite_link as string | null | undefined) ?? null;
  if (error) return { ok: false, message: `Akun dibuat, tetapi status permohonan gagal diperbarui: ${describeRpcError(error)}`, link };
  return link
    ? { ok: true, message: LINK_ONLY_MESSAGE, link }
    : { ok: true, message: `Disetujui. Undangan akun terkirim ke ${req.email}.` };
}

export async function rejectAccountRequest(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const note = String(formData.get("note") ?? "").trim();
  if (!note) return { ok: false, message: "Tulis alasan penolakan." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_account_request", {
    p_id: String(formData.get("request_id") ?? ""),
    p_approve: false,
    p_note: note,
  });
  if (error) return { ok: false, message: describeRpcError(error) };
  revalidatePath("/admin/pengguna");
  return { ok: true, message: "Permohonan ditolak." };
}

export async function updateProfile(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const id = String(formData.get("id") ?? "");
  const fullName = String(formData.get("full_name") ?? "").trim();
  if (!fullName) return { ok: false, message: "Nama lengkap wajib diisi." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .update({
      full_name: fullName,
      nip: String(formData.get("nip") ?? "").trim() || null,
      jabatan: String(formData.get("jabatan") ?? "").trim() || null,
      phone: String(formData.get("phone") ?? "").trim() || null,
      unit_id: String(formData.get("unit_id") ?? "") || null,
    })
    .eq("id", id)
    .select("id");
  if (error) return { ok: false, message: describeDbError(error) };
  if (!data?.length) return { ok: false, message: describeDbError({ code: "42501" }) };
  revalidatePath("/admin/pengguna");
  return { ok: true, message: "Profil disimpan." };
}

export async function grantRole(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const role = String(formData.get("role") ?? "");
  if (!ROLES.has(role)) return { ok: false, message: "Pilih peran." };
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const unitId = GLOBAL.has(role) ? null : String(formData.get("unit_id") ?? "") || null;
  const { error } = await supabase.from("user_roles").insert({
    user_id: String(formData.get("user_id") ?? ""),
    role_code: role,
    unit_id: unitId,
    granted_by: claims?.claims?.sub,
  });
  if (error) return { ok: false, message: describeDbError(error) };
  revalidatePath("/admin/pengguna");
  return { ok: true, message: "Peran diberikan." };
}

export async function revokeRole(formData: FormData) {
  const supabase = await createClient();
  await supabase.rpc("revoke_user_role", { p_user_role_id: String(formData.get("id") ?? "") });
  revalidatePath("/admin/pengguna");
}

export async function setUserActive(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const result = await invokeAdminUsers({
    action: "set_active",
    user_id: String(formData.get("user_id") ?? ""),
    active: formData.get("active") === "true",
  });
  if (result?.ok) revalidatePath("/admin/pengguna");
  return result?.ok ? { ok: true, message: "Status akun diperbarui." } : result;
}

export async function resetMfa(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const result = await invokeAdminUsers({
    action: "reset_mfa",
    user_id: String(formData.get("user_id") ?? ""),
  });
  return result?.ok
    ? { ok: true, message: "MFA direset. Pengguna akan mendaftarkan ulang saat masuk." }
    : result;
}

/** Tautan atur ulang kata sandi tanpa email, untuk disampaikan Admin lewat WhatsApp. */
export async function createRecoveryLink(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const result = await invokeAdminUsers({
    action: "recovery_link",
    user_id: String(formData.get("user_id") ?? ""),
  });
  if (!result.ok) return result;
  const link = (result.data?.link as string | undefined) ?? null;
  if (!link) return { ok: false, message: "Gagal membuat tautan." };
  return {
    ok: true,
    message: "Tautan berlaku sekali pakai dan kedaluwarsa dalam 1 jam. Kirim hanya ke pemilik akun.",
    link,
  };
}
