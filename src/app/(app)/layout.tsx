import { redirect } from "next/navigation";
import { Suspense } from "react";
import { BrandLogos } from "@/components/brand";
import { SideNav } from "@/components/side-nav";
import { ROLE_LABELS, getAccess, hasRole } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <Shell>{children}</Shell>
    </Suspense>
  );
}

async function Shell({ children }: { children: React.ReactNode }) {
  const access = await getAccess();
  if (!access) redirect("/masuk");
  if (!access.is_active) redirect("/masuk?nonaktif=1");
  if (access.mfa_required && access.aal !== "aal2") redirect("/masuk/mfa");

  const supabase = await createClient();
  const { count: unread } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .is("read_at", null);

  const showAdmin = hasRole(access, "admin_pusat");
  const showAudit = showAdmin || hasRole(access, "simrs");

  return (
    <div className="flex min-h-screen">
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white md:flex print:hidden">
        <div className="border-b border-slate-200 px-5 py-4">
          <BrandLogos size="sm" />
          <div className="mt-3 leading-tight">
            <p className="text-sm font-semibold text-brand-700">Dokumentasi Rapat</p>
            <p className="text-xs text-slate-500">{access.unit_name ?? (showAdmin ? "Seluruh unit (Admin Pusat)" : "Unit belum diatur")}</p>
          </div>
        </div>
        <SideNav showAdmin={showAdmin} showAudit={showAudit} unread={unread ?? 0} />
        <div className="border-t border-slate-200 px-5 py-4">
          <p className="truncate text-sm font-medium">{access.full_name}</p>
          <p className="truncate text-xs text-slate-500">
            {access.roles.map((r) => ROLE_LABELS[r.role]).join(", ") || "Belum ada peran"}
          </p>
          <a href="/auth/atur-sandi" className="mt-3 block text-sm font-medium text-brand-700 hover:underline">
            Ganti kata sandi
          </a>
          <form action="/auth/keluar" method="post" className="mt-3">
            <button type="submit" className="btn-secondary w-full">
              Keluar
            </button>
          </form>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="h-1 bg-gradient-to-r from-brand-700 via-brand-600 to-accent-500 print:hidden" aria-hidden="true" />
        {/* Bilah atas untuk layar kecil, tempat sidebar disembunyikan */}
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 md:hidden print:hidden">
          <BrandLogos size="sm" />
          <div className="flex items-center gap-4">
            <a href="/auth/atur-sandi" className="text-sm font-medium text-brand-700">
              Ganti sandi
            </a>
            <form action="/auth/keluar" method="post">
              <button type="submit" className="text-sm font-medium text-brand-700">
                Keluar
              </button>
            </form>
          </div>
        </header>
        <main className="min-w-0 flex-1 px-4 py-6 md:px-8 print:p-0">{children}</main>
      </div>
    </div>
  );
}

function ShellSkeleton() {
  return (
    <div className="flex min-h-screen">
      <aside className="hidden w-64 border-r border-slate-200 bg-white md:block" />
      <main className="flex-1 px-8 py-6 text-sm text-slate-500">Memuat…</main>
    </div>
  );
}
