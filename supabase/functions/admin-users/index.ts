// Edge Function: pengelolaan akun oleh Admin Pusat (undang, aktif/nonaktif, reset MFA).
// Membutuhkan service role, sehingga hanya berjalan di server dan selalu memverifikasi
// bahwa pemanggil adalah Admin Pusat dengan sesi MFA (aal2).
import { adminClient, userClient } from "../_shared/clients.ts";
import { corsHeaders, fail, json } from "../_shared/http.ts";

const ROLE_CODES = new Set([
  "admin_pusat",
  "simrs",
  "penyelenggara",
  "notulis",
  "pimpinan_rapat",
  "peserta",
]);
const GLOBAL_ROLES = new Set(["admin_pusat", "simrs"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const APP_ORIGIN = Deno.env.get("APP_ORIGIN") ?? "";

type RoleInput = { role: string; unit_id?: string | null };

type Body =
  | {
      action: "invite";
      email: string;
      full_name: string;
      nip?: string;
      jabatan?: string;
      unit_id?: string;
      roles?: RoleInput[];
    }
  | { action: "set_active"; user_id: string; active: boolean }
  | { action: "reset_mfa"; user_id: string };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return fail("Metode tidak didukung", 405);

  const caller = userClient(req);
  const { data: claims } = await caller.auth.getClaims();
  const callerId = claims?.claims?.sub as string | undefined;
  if (!callerId) return fail("Belum masuk", 401);

  const { data: isAdmin, error: adminError } = await caller.rpc("current_user_is_admin");
  if (adminError || isAdmin !== true) {
    return fail("Hanya Admin Pusat dengan verifikasi dua langkah", 403);
  }

  let body: Body;
  try {
    body = await req.json();
  } catch {
    return fail("Body JSON tidak valid");
  }

  const admin = adminClient();
  const audit = (action: string, entityId: string, detail: Record<string, unknown>) =>
    admin.rpc("write_audit", {
      p_action: action,
      p_entity_type: "auth_user",
      p_entity_id: entityId,
      p_detail: detail,
      p_actor_id: callerId,
    });

  switch (body.action) {
    case "invite": {
      const email = String(body.email ?? "").trim().toLowerCase();
      const fullName = String(body.full_name ?? "").trim();
      if (!EMAIL.test(email)) return fail("Email tidak valid");
      if (!fullName) return fail("Nama lengkap wajib diisi");
      if (body.unit_id && !UUID.test(body.unit_id)) return fail("Unit tidak valid");

      const roles = (body.roles ?? []).filter((r) => ROLE_CODES.has(r.role));
      for (const r of roles) {
        if (GLOBAL_ROLES.has(r.role) && r.unit_id) return fail("Peran admin/SIMRS berlaku global");
        if (r.unit_id && !UUID.test(r.unit_id)) return fail("Unit peran tidak valid");
      }

      if (body.unit_id) {
        const { data: unit } = await admin
          .from("units")
          .select("id")
          .eq("id", body.unit_id)
          .eq("is_active", true)
          .maybeSingle();
        if (!unit) return fail("Unit tidak ditemukan atau nonaktif");
      }

      const { data: invited, error } = await admin.auth.admin.inviteUserByEmail(email, {
        data: {
          full_name: fullName,
          nip: body.nip?.trim() || null,
          jabatan: body.jabatan?.trim() || null,
          unit_id: body.unit_id || null,
        },
        redirectTo: APP_ORIGIN ? `${APP_ORIGIN}/auth/atur-sandi` : undefined,
      });
      if (error || !invited?.user) {
        const exists = error?.message?.toLowerCase().includes("already");
        return fail(exists ? "Email sudah terdaftar" : "Gagal mengirim undangan akun", exists ? 409 : 500);
      }

      const userId = invited.user.id;
      if (roles.length) {
        const { error: roleError } = await admin.from("user_roles").insert(
          roles.map((r) => ({
            user_id: userId,
            role_code: r.role,
            unit_id: GLOBAL_ROLES.has(r.role) ? null : r.unit_id || null,
            granted_by: callerId,
          })),
        );
        if (roleError) return fail("Akun dibuat, tetapi peran gagal disimpan. Atur ulang perannya.", 500);
      }

      await audit("create", userId, { email, roles: roles.map((r) => r.role) });
      return json({ user_id: userId });
    }

    case "set_active": {
      if (!UUID.test(body.user_id)) return fail("Pengguna tidak valid");
      if (body.user_id === callerId && !body.active) {
        return fail("Anda tidak dapat menonaktifkan akun sendiri");
      }
      const { error } = await admin.auth.admin.updateUserById(body.user_id, {
        ban_duration: body.active ? "none" : "876000h",
      });
      if (error) return fail("Gagal memperbarui status akun", 500);
      const { error: profileError } = await admin
        .from("profiles")
        .update({ is_active: body.active })
        .eq("id", body.user_id);
      if (profileError) return fail("Gagal memperbarui profil", 500);
      await audit(body.active ? "grant" : "revoke", body.user_id, { is_active: body.active });
      return json({ ok: true });
    }

    case "reset_mfa": {
      if (!UUID.test(body.user_id)) return fail("Pengguna tidak valid");
      const { data, error } = await admin.auth.admin.mfa.listFactors({ userId: body.user_id });
      if (error) return fail("Gagal membaca faktor MFA", 500);
      for (const factor of data?.factors ?? []) {
        const { error: delError } = await admin.auth.admin.mfa.deleteFactor({
          id: factor.id,
          userId: body.user_id,
        });
        if (delError) return fail("Gagal menghapus faktor MFA", 500);
      }
      await audit("revoke", body.user_id, { mfa_reset: true, factors: data?.factors?.length ?? 0 });
      return json({ ok: true });
    }

    default:
      return fail("Aksi tidak dikenal");
  }
});
