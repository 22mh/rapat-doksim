"use server";

import { revalidatePath } from "next/cache";
import { describeDbError, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";

const ROLES = new Set(["admin_pusat", "simrs", "penyelenggara", "notulis", "pimpinan_rapat", "peserta"]);
const GLOBAL = new Set(["admin_pusat", "simrs"]);

async function invokeAdminUsers(body: Record<string, unknown>): Promise<ActionResult> {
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
  return { ok: true, message: (data as { message?: string })?.message ?? "Berhasil." };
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
  if (result?.ok) {
    revalidatePath("/admin/pengguna");
    return { ok: true, message: "Undangan akun terkirim ke email pengguna." };
  }
  return result;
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
