import type { NextRequest } from "next/server";
import { pct, reportRange, type Report } from "@/lib/report";
import { createClient } from "@/lib/supabase/server";

function csv(rows: (string | number | null)[][]) {
  return rows
    .map((r) => r.map((v) => (v === null ? "" : `"${String(v).replace(/"/g, '""')}"`)).join(";"))
    .join("\r\n");
}

export async function GET(request: NextRequest) {
  const params = Object.fromEntries(request.nextUrl.searchParams.entries());
  const { from, to, unit } = reportRange(params);
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return new Response("Silakan masuk.", { status: 401 });

  const { data, error } = await supabase.rpc("report_summary", { p_from: from, p_to: to, p_unit: unit });
  if (error || !data) return new Response("Gagal membuat laporan.", { status: 500 });
  const { error: logError } = await supabase.rpc("log_report_export", { p_from: from, p_to: to, p_unit: unit });
  if (logError) return new Response("Ekspor tidak dapat dicatat; dibatalkan.", { status: 403 });

  const r = data as Report;
  const body = csv([
    ["Laporan dokumentasi rapat", `${from} s.d. ${to}`],
    [],
    ["Rapat terlaksana", r.terlaksana],
    ["Notulen final", r.final],
    ["Kelengkapan (%)", pct(r.final, r.terlaksana)],
    ["Menunggu pengesahan", r.menunggu_pengesahan],
    ["Rata-rata hari pengesahan", r.rata_hari_pengesahan],
    ["Tindak lanjut total", r.tindak_lanjut.total],
    ["Tindak lanjut selesai", r.tindak_lanjut.selesai],
    ["Tindak lanjut terlambat", r.tindak_lanjut.terlambat],
    [],
    ["Unit", "Terlaksana", "Final", "Kelengkapan (%)", "TL aktif", "TL terlambat"],
    ...r.per_unit.map((u) => [u.unit, u.terlaksana, u.final, pct(u.final, u.terlaksana), u.tl_aktif, u.tl_terlambat]),
    [],
    ["Belum final: nomor", "Judul", "Unit", "Status", "Hari sejak rapat"],
    ...r.belum_final.map((m) => [m.number, m.title, m.unit, m.status, m.hari]),
  ]);
  return new Response("\uFEFF" + body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="laporan-rapat-${from}-${to}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
