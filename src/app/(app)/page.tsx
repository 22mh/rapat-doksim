import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { ROLE_LABELS, getAccess } from "@/lib/access";

export const metadata: Metadata = { title: "Dashboard" };

export default function DashboardPage() {
  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Ringkasan kelengkapan dokumentasi rapat akan tampil di sini mulai modul 7."
      />
      <Suspense fallback={<p className="text-sm text-slate-500">Memuat…</p>}>
        <Welcome />
      </Suspense>
    </>
  );
}

async function Welcome() {
  const access = await getAccess();
  if (!access) return null;
  return (
    <div className="card max-w-2xl p-6">
      <p className="text-lg font-medium">Selamat datang, {access.full_name}.</p>
      <dl className="mt-4 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-slate-500">Unit</dt>
          <dd className="font-medium">{access.unit_name ?? "Belum diatur"}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Peran</dt>
          <dd className="font-medium">
            {access.roles.length
              ? access.roles.map((r) => ROLE_LABELS[r.role]).join(", ")
              : "Belum ada peran. Hubungi Admin Pusat."}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Verifikasi dua langkah</dt>
          <dd className="font-medium">{access.aal === "aal2" ? "Aktif di sesi ini" : "Tidak aktif"}</dd>
        </div>
      </dl>
    </div>
  );
}
