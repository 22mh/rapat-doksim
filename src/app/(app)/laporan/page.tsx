import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { StatusBadge } from "@/components/badges";
import { PageHeader } from "@/components/page-header";
import { fmtDateTime, type MeetingStatus } from "@/lib/meetings";
import { pct, reportRange, type Report } from "@/lib/report";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Laporan" };

export default function LaporanPage({ searchParams }: PageProps<"/laporan">) {
  return (
    <>
      <PageHeader
        title="Laporan"
        description="Kelengkapan dokumentasi rapat dan penyelesaian tindak lanjut, sebatas rapat yang dapat Anda lihat."
      />
      <Suspense fallback={<p className="text-sm text-slate-500">Memuat…</p>}>
        <ReportView searchParams={searchParams} />
      </Suspense>
    </>
  );
}

function Stat({ label, value, hint, tone = "slate" }: { label: string; value: string; hint?: string; tone?: "slate" | "green" | "red" | "amber" }) {
  const color = { slate: "text-slate-900", green: "text-emerald-700", red: "text-red-700", amber: "text-amber-700" }[tone];
  return (
    <div className="card p-4">
      <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${color}`}>{value}</p>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

async function ReportView({ searchParams }: { searchParams: PageProps<"/laporan">["searchParams"] }) {
  const { from, to, unit } = reportRange(await searchParams);
  const supabase = await createClient();
  const [{ data, error }, { data: units }] = await Promise.all([
    supabase.rpc("report_summary", { p_from: from, p_to: to, p_unit: unit }),
    supabase.from("units").select("id, name").eq("is_active", true).order("name"),
  ]);
  const r = data as Report | null;
  const qs = new URLSearchParams({ dari: from, sampai: to, ...(unit && { unit }) });

  return (
    <div className="space-y-6">
      <form className="flex flex-wrap items-end gap-2" action="/laporan">
        <div>
          <label className="label" htmlFor="dari">
            Dari
          </label>
          <input id="dari" name="dari" type="date" defaultValue={from} className="input" />
        </div>
        <div>
          <label className="label" htmlFor="sampai">
            Sampai
          </label>
          <input id="sampai" name="sampai" type="date" defaultValue={to} className="input" />
        </div>
        <div>
          <label className="label" htmlFor="unit">
            Unit (termasuk unit di bawahnya)
          </label>
          <select id="unit" name="unit" defaultValue={unit ?? ""} className="input w-56">
            <option value="">Semua unit</option>
            {(units ?? []).map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn-secondary">
          Terapkan
        </button>
        <a href={`/laporan/ekspor?${qs}`} className="btn-secondary">
          Ekspor CSV
        </a>
      </form>

      {(error || !r) && <p className="text-sm text-red-700">Gagal memuat laporan.</p>}
      {r && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat
              label="Dokumentasi lengkap"
              value={pct(r.final, r.terlaksana) === null ? "-" : `${pct(r.final, r.terlaksana)}%`}
              hint={`${r.final} dari ${r.terlaksana} rapat terlaksana sudah final`}
              tone={r.terlaksana > 0 && r.final === r.terlaksana ? "green" : "amber"}
            />
            <Stat label="Menunggu pengesahan" value={String(r.menunggu_pengesahan)} hint={`${r.notulensi} masih tahap notulensi`} />
            <Stat
              label="Rata-rata waktu pengesahan"
              value={r.rata_hari_pengesahan === null ? "-" : `${r.rata_hari_pengesahan} hari`}
              hint="dari selesai rapat sampai notulen disahkan"
            />
            <Stat
              label="Rapat"
              value={String(r.total)}
              hint={`${r.terjadwal} terjadwal · ${r.ditunda} ditunda · ${r.dibatalkan} dibatalkan`}
            />
            <Stat
              label="Tindak lanjut selesai"
              value={pct(r.tindak_lanjut.selesai, r.tindak_lanjut.total) === null ? "-" : `${pct(r.tindak_lanjut.selesai, r.tindak_lanjut.total)}%`}
              hint={`${r.tindak_lanjut.selesai} dari ${r.tindak_lanjut.total}`}
              tone="green"
            />
            <Stat
              label="Selesai tepat waktu"
              value={pct(r.tindak_lanjut.tepat_waktu, r.tindak_lanjut.selesai) === null ? "-" : `${pct(r.tindak_lanjut.tepat_waktu, r.tindak_lanjut.selesai)}%`}
              hint={`${r.tindak_lanjut.tepat_waktu} dari ${r.tindak_lanjut.selesai} yang selesai`}
            />
            <Stat label="Tindak lanjut aktif" value={String(r.tindak_lanjut.aktif)} />
            <Stat label="Tindak lanjut terlambat" value={String(r.tindak_lanjut.terlambat)} tone={r.tindak_lanjut.terlambat > 0 ? "red" : "slate"} />
          </div>

          <section className="card overflow-x-auto">
            <h2 className="border-b border-slate-200 px-5 py-3 font-semibold">Per unit penyelenggara</h2>
            {r.per_unit.length === 0 ? (
              <p className="px-5 py-6 text-sm text-slate-500">Belum ada rapat terlaksana pada periode ini.</p>
            ) : (
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Unit</th>
                    <th className="px-4 py-2 text-right">Terlaksana</th>
                    <th className="px-4 py-2 text-right">Final</th>
                    <th className="px-4 py-2 text-right">Kelengkapan</th>
                    <th className="px-4 py-2 text-right">TL aktif</th>
                    <th className="px-4 py-2 text-right">TL terlambat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {r.per_unit.map((u) => (
                    <tr key={u.unit}>
                      <td className="px-4 py-2">{u.unit}</td>
                      <td className="px-4 py-2 text-right">{u.terlaksana}</td>
                      <td className="px-4 py-2 text-right">{u.final}</td>
                      <td className="px-4 py-2 text-right">{pct(u.final, u.terlaksana)}%</td>
                      <td className="px-4 py-2 text-right">{u.tl_aktif}</td>
                      <td className={`px-4 py-2 text-right ${u.tl_terlambat > 0 ? "font-semibold text-red-700" : ""}`}>{u.tl_terlambat}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="card">
            <h2 className="border-b border-slate-200 px-5 py-3 font-semibold">
              Rapat terlaksana yang notulennya belum final ({r.belum_final.length})
            </h2>
            {r.belum_final.length === 0 ? (
              <p className="px-5 py-6 text-sm text-emerald-700">Semua rapat terlaksana sudah terdokumentasi final.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {r.belum_final.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
                    <div>
                      <Link href={`/rapat/${m.id}`} className="font-medium text-brand-700 hover:underline">
                        {m.title}
                      </Link>
                      <p className="text-xs text-slate-500">
                        {m.number} · {m.unit} · {fmtDateTime(m.start_at)}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <StatusBadge status={m.status as MeetingStatus} />
                      <span className={`text-xs ${m.hari > 3 ? "font-semibold text-red-700" : "text-slate-500"}`}>{m.hari} hari</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
