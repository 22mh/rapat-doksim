import { redirect } from "next/navigation";
import { Suspense } from "react";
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
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white md:flex">
        <div className="flex items-center gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600 text-sm font-bold text-white">
            DR
          </div>
          <div className="leading-tight">
            <p className="text-sm font-semibold">Dokumentasi Rapat</p>
            <p className="text-xs text-slate-500">{access.unit_name ?? "Unit belum diatur"}</p>
          </div>
        </div>
        <SideNav showAdmin={showAdmin} showAudit={showAudit} unread={unread ?? 0} />
        <div className="border-t border-slate-200 px-5 py-4">
          <p className="truncate text-sm font-medium">{access.full_name}</p>
          <p className="truncate text-xs text-slate-500">
            {access.roles.map((r) => ROLE_LABELS[r.role]).join(", ") || "Belum ada peran"}
          </p>
          <form action="/auth/keluar" method="post" className="mt-3">
            <button type="submit" className="btn-secondary w-full">
              Keluar
            </button>
          </form>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-4 py-6 md:px-8">{children}</main>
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
