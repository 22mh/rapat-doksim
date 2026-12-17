export type Report = {
  total: number;
  dibatalkan: number;
  ditunda: number;
  terjadwal: number;
  terlaksana: number;
  final: number;
  menunggu_pengesahan: number;
  notulensi: number;
  rata_hari_pengesahan: number | null;
  tindak_lanjut: { total: number; selesai: number; tepat_waktu: number; aktif: number; terlambat: number };
  per_unit: { unit: string; terlaksana: number; final: number; tl_aktif: number; tl_terlambat: number }[];
  belum_final: { id: string; number: string; title: string; start_at: string; unit: string; status: string; hari: number }[];
};

export function pct(part: number, whole: number) {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Rentang laporan dari query string; bawaan: awal tahun berjalan s.d. hari ini (WIB). */
export function reportRange(params: Record<string, string | string[] | undefined>) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
  const from = typeof params.dari === "string" && DATE_RE.test(params.dari) ? params.dari : `${today.slice(0, 4)}-01-01`;
  const to = typeof params.sampai === "string" && DATE_RE.test(params.sampai) ? params.sampai : today;
  const unit = typeof params.unit === "string" && /^[0-9a-f-]{36}$/i.test(params.unit) ? params.unit : null;
  return { from, to, unit };
}
