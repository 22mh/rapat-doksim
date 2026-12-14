import "server-only";
import { createClient } from "@/lib/supabase/server";

export type RoleCode =
  | "admin_pusat"
  | "simrs"
  | "penyelenggara"
  | "notulis"
  | "pimpinan_rapat"
  | "peserta";

export type Access = {
  user_id: string;
  full_name: string;
  unit_id: string | null;
  unit_name: string | null;
  is_active: boolean;
  roles: { role: RoleCode; unit_id: string | null }[];
  mfa_required: boolean;
  aal: "aal1" | "aal2";
};

/** Profil, peran aktif, dan status MFA pengguna yang sedang masuk (null bila tamu). */
export async function getAccess(): Promise<Access | null> {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return null;
  const { data, error } = await supabase.rpc("my_access");
  if (error || !data) return null;
  return data as Access;
}

export function hasRole(access: Access, role: RoleCode) {
  return access.roles.some((r) => r.role === role);
}

/** Admin Pusat diakui hanya dengan sesi MFA (sama dengan aturan RLS). */
export function isAdmin(access: Access) {
  return hasRole(access, "admin_pusat") && access.aal === "aal2";
}

export function isSimrs(access: Access) {
  return hasRole(access, "simrs") && access.aal === "aal2";
}

export const ROLE_LABELS: Record<RoleCode, string> = {
  admin_pusat: "Admin Pusat",
  simrs: "Petugas SIMRS",
  penyelenggara: "Penyelenggara",
  notulis: "Notulis",
  pimpinan_rapat: "Pimpinan Rapat",
  peserta: "Peserta",
};
