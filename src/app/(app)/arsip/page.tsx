import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SecurityBadge, StatusBadge } from "@/components/badges";
import { PageHeader } from "@/components/page-header";
import { getAccess, isAdmin, isSimrs } from "@/lib/access";
import { MEETING_TYPES, MEETING_TYPE_LABEL, type MeetingStatus, type MeetingType, type SecurityClass } from "@/lib/meetings";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Arsip" };

type Row = {
  id: string;
  number: string;
  title: string;
  type: MeetingType;
  security_class: SecurityClass;
  status: MeetingStatus;
  start_at: string;
  unit_name: string;
  archived_at: string | null;
  retain_until: string | null;
  can_view_minutes: boolean;
};

function fmtDay(d: string) {
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" }).format(new Date(d));
}

export default function ArsipPage({ searchParams }: PageProps<"/arsip">) {
  return (
    <Suspense fallback={<p className="text-sm text-slate-500">Memuat…</p>}>
      <Archive searchParams={searchParams} />
    </Suspense>
  );
}

async function Archive({ searchParams }: { searchParams: PageProps<"/arsip">["searchParams"] }) {
  const params = await searchParams;
  const year = typeof params.tahun === "string" && /^\d{4}$/.test(params.tahun) ? Number(params.tahun) : null;
  const unit = typeof params.unit === "string" && /^[0-9a-f-]{36}$/i.test(params.unit) ? params.unit : null;
  const type = typeof params.jenis === "string" && params.jenis in MEETING_TYPE_LABEL ? params.jenis : null;
  const q = typeof params.q === "string" && params.q.trim() ? params.q.trim().slice(0, 100) : null;

  const access = await getAccess();
  const admin = access ? isAdmin(access) : false;
  const simrs = access ? isSimrs(access) : false;
  const supabase = await createClient();
  const [{ data, error }, { data: units }] = await Promise.all([
    supabase.rpc("archive_list", { p_year: year, p_unit: unit, p_type: type, p_q: q }),
    supabase.from("units").select("id, name").eq("is_active", true).order("name"),
  ]);
  const rows = (data ?? []) as Row[];
  const thisYear = new Date().getFullYear();

  return (
    <>
      <PageHeader
        title="Arsip"
        description="Rapat dengan notulen final. Arsip disimpan 10 tahun; pemusnahan baru dapat diusulkan setelah 10 tahun 1 bulan."
        actions={
          <div className="flex flex-wrap gap-2">
            {admin && (
              <Link href="/arsip/izin" className="btn-secondary">
                Izin akses
              </Link>
            )}
            {(admin || simrs) && (
              <Link href="/arsip/pemusnahan" className="btn-secondary">
                Pemusnahan
              </Link>
            )}
          </div>
        }
      />
      <form className="mb-4 flex flex-wrap items-end gap-2" action="/arsip">
        <input name="q" defaultValue={q ?? ""} placeholder="Cari judul atau nomor" className="input w-56" aria-label="Cari" />
        <select name="tahun" defaultValue={year ?? ""} className="input w-32" aria-label="Tahun">
          <option value="">Semua tahun</option>
          {Array.from({ length: 11 }, (_, i) => thisYear - i).map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        <select name="unit" defaultValue={unit ?? ""} className="input w-56" aria-label="Unit">
          <option value="">Semua unit</option>
          {(units ?? []).map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
        <select name="jenis" defaultValue={type ?? ""} className="input w-40" aria-label="Jenis">
          <option value="">Semua jenis</option>
          {MEETING_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        <button type="submit" className="btn-secondary">
          Terapkan
        </button>
      </form>
      {error && <p className="text-sm text-red-700">Gagal memuat arsip.</p>}
      {rows.length === 0 ? (
        <div className="card p-8 text-center text-sm text-slate-500">Belum ada rapat dengan notulen final.</div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Tanggal</th>
                <th className="px-4 py-3">Rapat</th>
                <th className="px-4 py-3">Unit</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Retensi s.d.</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap px-4 py-3">{fmtDay(r.start_at)}</td>
                  <td className="px-4 py-3">
                    <p className="font-medium">{r.title}</p>
                    <p className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      {r.number} · {MEETING_TYPE_LABEL[r.type]} <SecurityBadge value={r.security_class} />
                    </p>
                  </td>
                  <td className="px-4 py-3">{r.unit_name}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">{r.retain_until ? fmtDay(r.retain_until) : "-"}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    {r.can_view_minutes ? (
                      <Link href={`/rapat/${r.id}/notulen/final`} className="text-brand-700 hover:underline">
                        Notulen final
                      </Link>
                    ) : (
                      <Link href={`/rapat/${r.id}/notulen`} className="text-slate-600 hover:underline">
                        Minta akses
                      </Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
