export const MEETING_TYPES = [
  { value: "rutin", label: "Rutin" },
  { value: "koordinasi", label: "Koordinasi" },
  { value: "komite", label: "Komite" },
  { value: "darurat", label: "Darurat" },
  { value: "eksternal", label: "Dengan pihak eksternal" },
] as const;

export type MeetingType = (typeof MEETING_TYPES)[number]["value"];

export const MEETING_TYPE_LABEL = Object.fromEntries(
  MEETING_TYPES.map((t) => [t.value, t.label]),
) as Record<MeetingType, string>;

export type MeetingStatus =
  | "draf"
  | "terjadwal"
  | "berlangsung"
  | "notulensi"
  | "menunggu_pengesahan"
  | "final"
  | "diarsipkan"
  | "ditunda"
  | "dibatalkan";

export const STATUS_META: Record<MeetingStatus, { label: string; className: string }> = {
  draf: { label: "Draf", className: "bg-slate-100 text-slate-700" },
  terjadwal: { label: "Terjadwal", className: "bg-blue-50 text-blue-700" },
  berlangsung: { label: "Berlangsung", className: "bg-indigo-50 text-indigo-700" },
  notulensi: { label: "Notulensi", className: "bg-amber-50 text-amber-800" },
  menunggu_pengesahan: { label: "Menunggu pengesahan", className: "bg-orange-50 text-orange-800" },
  final: { label: "Final", className: "bg-emerald-50 text-emerald-800" },
  diarsipkan: { label: "Diarsipkan", className: "bg-teal-50 text-teal-800" },
  ditunda: { label: "Ditunda", className: "bg-yellow-50 text-yellow-800" },
  dibatalkan: { label: "Dibatalkan", className: "bg-red-50 text-red-700" },
};

export type SecurityClass = "terbuka" | "rahasia";

export const PARTICIPANT_ROLES = [
  { value: "peserta", label: "Peserta" },
  { value: "notulis", label: "Notulis" },
  { value: "pimpinan_rapat", label: "Pimpinan Rapat" },
  { value: "narasumber", label: "Narasumber" },
  { value: "penyelenggara", label: "Penyelenggara" },
] as const;

export type ParticipantRole = (typeof PARTICIPANT_ROLES)[number]["value"];

export const PARTICIPANT_ROLE_LABEL = Object.fromEntries(
  PARTICIPANT_ROLES.map((r) => [r.value, r.label]),
) as Record<ParticipantRole, string>;

export const INVITATION_STATUS_LABEL: Record<string, string> = {
  antre: "Dalam antrean",
  terkirim: "Terkirim",
  gagal: "Gagal kirim",
  dibaca: "Dibaca",
};

const TZ = "Asia/Jakarta";

export function fmtDate(iso: string) {
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "full", timeZone: TZ }).format(new Date(iso));
}

export function fmtTime(iso: string) {
  return new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: TZ })
    .format(new Date(iso))
    .replace(":", ".");
}

export function fmtDateTime(iso: string) {
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: TZ }).format(
    new Date(iso),
  );
}

/** Tanggal dan jam lokal WIB (YYYY-MM-DD, HH:MM) dari waktu ISO, untuk mengisi input form. */
export function toWibParts(iso: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
}

/** Gabungkan tanggal + jam WIB menjadi ISO dengan zona +07:00. */
export function fromWibParts(date: string, time: string) {
  return `${date}T${time}:00+07:00`;
}

/** Kunci bulan YYYY-MM (WIB) untuk navigasi kalender. */
export function monthKey(iso: string) {
  return toWibParts(iso).date.slice(0, 7);
}

export function shiftMonth(key: string, delta: number) {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function monthLabel(key: string) {
  const [y, m] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, 1)),
  );
}

/** Rentang ISO [awal, akhir) satu bulan dalam WIB. */
export function monthRange(key: string) {
  return { from: `${key}-01T00:00:00+07:00`, to: `${shiftMonth(key, 1)}-01T00:00:00+07:00` };
}

export function currentMonthKey() {
  return monthKey(new Date().toISOString());
}

/** Sel kalender bulan (Senin sebagai awal minggu): tanggal YYYY-MM-DD atau null untuk sel kosong. */
export function calendarCells(key: string) {
  const [y, m] = key.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7;
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= days; d++) cells.push(`${key}-${String(d).padStart(2, "0")}`);
  while (cells.length % 7) cells.push(null);
  return cells;
}

export type AttendanceStatus = "hadir" | "terlambat" | "izin" | "tidak_hadir";
export type AttendanceMethod = "login" | "token" | "manual" | "sistem";

export const ATTENDANCE_META: Record<AttendanceStatus, { label: string; className: string }> = {
  hadir: { label: "Hadir", className: "bg-emerald-50 text-emerald-800" },
  terlambat: { label: "Terlambat", className: "bg-amber-50 text-amber-800" },
  izin: { label: "Izin", className: "bg-sky-50 text-sky-800" },
  tidak_hadir: { label: "Tidak hadir", className: "bg-red-50 text-red-700" },
};

export const ATTENDANCE_METHOD_LABEL: Record<AttendanceMethod, string> = {
  login: "Tombol hadir",
  token: "Link/QR",
  manual: "Dicatat manual",
  sistem: "Otomatis saat ditutup",
};

export const CHAIR_RULE_LABEL: Record<string, string> = {
  pimpinan_ditandai: "peserta yang ditandai sebagai Pimpinan Rapat",
  level_unit_tertinggi: "peserta dari unit dengan level tertinggi",
  dipilih_penyelenggara: "dipilih saat menutup absensi",
};
