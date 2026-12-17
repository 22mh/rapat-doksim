import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminGate } from "@/components/admin-gate";
import { PageHeader } from "@/components/page-header";
import { createClient } from "@/lib/supabase/server";
import { sortAsTree, type Unit } from "@/lib/units";
import { revokeRole } from "./actions";
import {
  AccountActions,
  AccountRequestCard,
  GrantRoleForm,
  InviteForm,
  ProfileForm,
  type AccountRequest,
} from "./user-forms";

export const metadata: Metadata = { title: "Pengguna dan peran" };

type Profile = {
  id: string;
  email: string;
  full_name: string;
  nip: string | null;
  jabatan: string | null;
  phone: string | null;
  unit_id: string | null;
  is_active: boolean;
};

type UserRole = {
  id: string;
  user_id: string;
  role_code: string;
  unit_id: string | null;
};

export default function PenggunaPage() {
  return (
    <>
      <PageHeader
        title="Pengguna dan peran"
        description="Undang pegawai, atur unit, dan berikan peran. Peran unit berlaku juga untuk unit di bawahnya."
      />
      <Suspense fallback={<p className="text-sm text-slate-500">Memuat…</p>}>
        <AdminGate>{() => <UserList />}</AdminGate>
      </Suspense>
    </>
  );
}

async function UserList() {
  const supabase = await createClient();
  const [profiles, userRoles, units, roles, requests] = await Promise.all([
    supabase.from("profiles").select("id, email, full_name, nip, jabatan, phone, unit_id, is_active").order("full_name"),
    supabase.from("active_user_roles").select("id, user_id, role_code, unit_id"),
    supabase.from("units").select("id, parent_id, level, code, name, path, is_active"),
    supabase.from("roles").select("code, name").order("name"),
    supabase
      .from("account_requests")
      .select("id, email, full_name, nip, jabatan, phone, unit_id, note, created_at")
      .eq("status", "menunggu")
      .order("created_at"),
  ]);
  if (profiles.error || userRoles.error || units.error || roles.error) {
    return <p className="text-sm text-red-700">Gagal memuat data pengguna.</p>;
  }

  const unitTree = sortAsTree((units.data ?? []) as Unit[]);
  const unitName = new Map(unitTree.map((u) => [u.id, u.name]));
  const unitOptions = unitTree
    .filter((u) => u.is_active)
    .map((u) => ({ id: u.id, label: `${"— ".repeat(u.depth)}${u.name}` }));
  const roleName = new Map((roles.data ?? []).map((r) => [r.code, r.name]));
  const activeRoles = (userRoles.data ?? []) as UserRole[];

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
      <div className="space-y-3">
        {(requests.data?.length ?? 0) > 0 && (
          <section id="permohonan" className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
            <div>
              <h2 className="text-base font-semibold">Permohonan akun ({requests.data?.length})</h2>
              <p className="text-sm text-slate-600">
                Diajukan lewat menu Daftar akun di halaman masuk. Periksa nama dan email, lalu setujui atau tolak.
              </p>
            </div>
            {((requests.data ?? []) as AccountRequest[]).map((r) => (
              <AccountRequestCard
                key={r.id}
                request={r}
                unitLabel={r.unit_id ? (unitName.get(r.unit_id) ?? "Unit tidak dikenal") : "Unit belum dipilih"}
                units={unitOptions}
                roles={roles.data ?? []}
              />
            ))}
          </section>
        )}
        {(profiles.data as Profile[]).map((user) => {
          const mine = activeRoles.filter((r) => r.user_id === user.id);
          return (
            <details key={user.id} className="card group">
              <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div>
                  <p className="font-medium">
                    {user.full_name}
                    {!user.is_active && (
                      <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-500">
                        nonaktif
                      </span>
                    )}
                  </p>
                  <p className="text-sm text-slate-500">
                    {user.email} · {user.unit_id ? unitName.get(user.unit_id) : "Unit belum diatur"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1">
                  {mine.length === 0 && <span className="text-xs text-slate-400">Tanpa peran</span>}
                  {mine.map((r) => (
                    <span key={r.id} className="rounded-full bg-brand-50 px-2 py-0.5 text-xs text-brand-700">
                      {roleName.get(r.role_code)}
                      {r.unit_id ? ` · ${unitName.get(r.unit_id)}` : ""}
                    </span>
                  ))}
                </div>
              </summary>
              <div className="grid gap-6 border-t border-slate-100 px-5 py-5 lg:grid-cols-2">
                <section>
                  <h3 className="mb-3 text-sm font-semibold">Profil</h3>
                  <ProfileForm user={user} units={unitOptions} />
                </section>
                <section className="space-y-5">
                  <div>
                    <h3 className="mb-2 text-sm font-semibold">Peran aktif</h3>
                    <ul className="space-y-1 text-sm">
                      {mine.length === 0 && <li className="text-slate-500">Belum ada peran.</li>}
                      {mine.map((r) => (
                        <li key={r.id} className="flex items-center justify-between gap-2">
                          <span>
                            {roleName.get(r.role_code)}{" "}
                            <span className="text-slate-500">
                              ({r.unit_id ? unitName.get(r.unit_id) : "global"})
                            </span>
                          </span>
                          <form action={revokeRole}>
                            <input type="hidden" name="id" value={r.id} />
                            <button type="submit" className="text-xs font-medium text-red-700 hover:underline">
                              Cabut
                            </button>
                          </form>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <GrantRoleForm userId={user.id} units={unitOptions} roles={roles.data ?? []} />
                  <div>
                    <h3 className="mb-2 text-sm font-semibold">Akun</h3>
                    <AccountActions userId={user.id} active={user.is_active} phone={user.phone} />
                  </div>
                </section>
              </div>
            </details>
          );
        })}
      </div>
      <div className="card h-fit p-5">
        <h2 className="mb-4 text-base font-semibold">Undang pengguna</h2>
        <InviteForm units={unitOptions} roles={roles.data ?? []} />
      </div>
    </div>
  );
}
