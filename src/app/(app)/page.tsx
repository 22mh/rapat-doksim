import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import Link from "next/link";
import { ROLE_LABELS, getAccess } from "@/lib/access";
import { pct, type Report } from "@/lib/report";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Dashboard" };

export default function DashboardPage() {
  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Ringkasan pekerjaan Anda dan kelengkapan dokumentasi rapat tahun ini."
      />
      <Suspense fallback={<p className="text-sm text-slate-500">Memuat…</p>}>
        <div className="space-y-6">
          <Summary />
          <Welcome />
        </div>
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

function Tile({ href, label, value, hint, alert }: { href: string; label: string; value: string; hint?: string; alert?: boolean }) {
  return (
    <Link href={href} className="card block p-4 transition hover:border-brand-300">
      <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${alert ? "text-red-700" : "text-slate-900"}`}>{value}</p>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </Link>
  );
}

async function Summary() {
  const supabase = await createClient();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
  const [{ data: inbox }, { data: actions }, { data: report }] = await Promise.all([
    supabase.rpc("approval_inbox"),
    supabase.rpc("action_list", { p_scope: "saya", p_status: "aktif" }),
    supabase.rpc("report_summary", { p_from: `${today.slice(0, 4)}-01-01`, p_to: today }),
  ]);
  const waiting = ((inbox ?? []) as { is_mine: boolean; minutes_status: string }[]).filter(
    (r) => r.is_mine && r.minutes_status === "diajukan",
  ).length;
  const mine = (actions ?? []) as { overdue: boolean }[];
  const overdue = mine.filter((a) => a.overdue).length;
  const r = report as Report | null;
  const complete = r ? pct(r.final, r.terlaksana) : null;
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Tile href="/persetujuan" label="Menunggu pengesahan Anda" value={String(waiting)} alert={waiting > 0} />
      <Tile
        href="/tindak-lanjut"
        label="Tindak lanjut Anda"
        value={String(mine.length)}
        hint={overdue > 0 ? `${overdue} terlambat` : "tidak ada yang terlambat"}
        alert={overdue > 0}
      />
      <Tile
        href="/laporan"
        label="Dokumentasi lengkap (tahun ini)"
        value={complete === null ? "-" : `${complete}%`}
        hint={r ? `${r.final} dari ${r.terlaksana} rapat terlaksana` : undefined}
      />
      <Tile
        href="/laporan"
        label="Belum final"
        value={r ? String(r.belum_final.length) : "-"}
        hint="rapat terlaksana tanpa notulen final"
        alert={Boolean(r && r.belum_final.some((m) => m.hari > 3))}
      />
    </div>
  );
}
