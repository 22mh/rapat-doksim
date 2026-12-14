import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SecurityBadge, StatusBadge } from "@/components/badges";
import { PageHeader } from "@/components/page-header";
import { getAccess, hasRole } from "@/lib/access";
import {
  MEETING_TYPE_LABEL,
  STATUS_META,
  calendarCells,
  currentMonthKey,
  fmtTime,
  monthLabel,
  monthRange,
  shiftMonth,
  toWibParts,
  type MeetingStatus,
  type MeetingType,
  type SecurityClass,
} from "@/lib/meetings";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Rapat" };

type Row = {
  id: string;
  number: string;
  title: string;
  type: MeetingType;
  status: MeetingStatus;
  security_class: SecurityClass;
  start_at: string;
  end_at: string;
  location: string;
  units: { name: string } | null;
};

export default function RapatPage({ searchParams }: PageProps<"/rapat">) {
  return (
    <Suspense fallback={<p className="text-sm text-slate-500">Memuat…</p>}>
      <MeetingsView searchParams={searchParams} />
    </Suspense>
  );
}

async function MeetingsView({ searchParams }: { searchParams: PageProps<"/rapat">["searchParams"] }) {
  const params = await searchParams;
  const view = params.tampilan === "kalender" ? "kalender" : "daftar";
  const month =
    typeof params.bulan === "string" && /^\d{4}-\d{2}$/.test(params.bulan) ? params.bulan : currentMonthKey();
  const status = typeof params.status === "string" && params.status in STATUS_META ? params.status : "";
  const q = typeof params.q === "string" ? params.q.trim() : "";

  const access = await getAccess();
  const canCreate = access ? hasRole(access, "penyelenggara") || hasRole(access, "admin_pusat") : false;

  const { from, to } = monthRange(month);
  const supabase = await createClient();
  let query = supabase
    .from("meetings")
    .select("id, number, title, type, status, security_class, start_at, end_at, location, units(name)")
    .is("deleted_at", null)
    .gte("start_at", from)
    .lt("start_at", to)
    .order("start_at");
  if (status) query = query.eq("status", status);
  if (q) query = query.or(`title.ilike.%${q.replace(/[%,()]/g, " ")}%,number.ilike.%${q.replace(/[%,()]/g, " ")}%`);
  const { data, error } = await query;
  const rows = (data ?? []) as unknown as Row[];

  const link = (overrides: Record<string, string>) => {
    const sp = new URLSearchParams({
      tampilan: view,
      bulan: month,
      ...(status && { status }),
      ...(q && { q }),
      ...overrides,
    });
    return `/rapat?${sp}`;
  };

  return (
    <>
      <PageHeader
        title="Rapat"
        description="Rapat yang dapat Anda lihat: unit Anda dan unit di bawahnya, rapat yang Anda hadiri, dan rapat dengan izin khusus."
        actions={
          canCreate && (
            <Link href="/rapat/baru" className="btn-primary">
              Buat rapat
            </Link>
          )
        }
      />

      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link href={link({ bulan: shiftMonth(month, -1) })} className="btn-secondary px-3" aria-label="Bulan sebelumnya">
            ‹
          </Link>
          <p className="min-w-40 text-center font-medium capitalize">{monthLabel(month)}</p>
          <Link href={link({ bulan: shiftMonth(month, 1) })} className="btn-secondary px-3" aria-label="Bulan berikutnya">
            ›
          </Link>
        </div>
        <form className="flex flex-wrap items-end gap-2" action="/rapat">
          <input type="hidden" name="tampilan" value={view} />
          <input type="hidden" name="bulan" value={month} />
          <input name="q" defaultValue={q} placeholder="Cari judul atau nomor" className="input w-56" aria-label="Cari rapat" />
          <select name="status" defaultValue={status} className="input w-48" aria-label="Status">
            <option value="">Semua status</option>
            {Object.entries(STATUS_META).map(([value, meta]) => (
              <option key={value} value={value}>
                {meta.label}
              </option>
            ))}
          </select>
          <button type="submit" className="btn-secondary">
            Terapkan
          </button>
        </form>
        <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5 text-sm">
          {(["daftar", "kalender"] as const).map((v) => (
            <Link
              key={v}
              href={link({ tampilan: v })}
              className={`rounded px-3 py-1.5 capitalize ${view === v ? "bg-brand-600 text-white" : "text-slate-700"}`}
            >
              {v}
            </Link>
          ))}
        </div>
      </div>

      {error && <p className="text-sm text-red-700">Gagal memuat rapat.</p>}
      {view === "daftar" ? <ListView rows={rows} /> : <CalendarView month={month} rows={rows} />}
    </>
  );
}

function ListView({ rows }: { rows: Row[] }) {
  if (rows.length === 0) {
    return <div className="card p-8 text-center text-sm text-slate-500">Tidak ada rapat pada bulan ini.</div>;
  }
  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-4 py-3">Waktu (WIB)</th>
            <th className="px-4 py-3">Rapat</th>
            <th className="px-4 py-3">Unit</th>
            <th className="px-4 py-3">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => {
            const { date } = toWibParts(r.start_at);
            return (
              <tr key={r.id} className="hover:bg-slate-50">
                <td className="whitespace-nowrap px-4 py-3">
                  <span className="font-medium">{date.split("-").reverse().join("/")}</span>
                  <span className="block text-xs text-slate-500">
                    {fmtTime(r.start_at)}–{fmtTime(r.end_at)}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <Link href={`/rapat/${r.id}`} className="font-medium text-brand-700 hover:underline">
                    {r.title}
                  </Link>
                  <span className="block text-xs text-slate-500">
                    {r.number} · {MEETING_TYPE_LABEL[r.type]} · {r.location}
                  </span>
                </td>
                <td className="px-4 py-3">{r.units?.name}</td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1">
                    <StatusBadge status={r.status} />
                    <SecurityBadge value={r.security_class} />
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const WEEKDAYS = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

function CalendarView({ month, rows }: { month: string; rows: Row[] }) {
  const byDate = new Map<string, Row[]>();
  for (const r of rows) {
    const d = toWibParts(r.start_at).date;
    byDate.set(d, [...(byDate.get(d) ?? []), r]);
  }
  return (
    <div className="card overflow-hidden">
      <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-center text-xs font-semibold uppercase text-slate-500">
        {WEEKDAYS.map((d) => (
          <div key={d} className="py-2">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {calendarCells(month).map((day, i) => (
          <div key={day ?? `kosong-${i}`} className="min-h-28 border-b border-r border-slate-100 p-1.5">
            {day && (
              <>
                <p className="text-xs font-medium text-slate-500">{Number(day.slice(8))}</p>
                <ul className="mt-1 space-y-1">
                  {(byDate.get(day) ?? []).map((r) => (
                    <li key={r.id}>
                      <Link
                        href={`/rapat/${r.id}`}
                        className={`block truncate rounded px-1.5 py-0.5 text-xs ${STATUS_META[r.status].className}`}
                        title={`${r.title} · ${r.location}`}
                      >
                        {fmtTime(r.start_at)} {r.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
