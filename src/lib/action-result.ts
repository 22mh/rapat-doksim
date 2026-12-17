/** link: tautan sekali pakai yang perlu disampaikan Admin sendiri (mis. lewat WhatsApp). */
export type ActionResult = { ok: boolean; message: string; link?: string | null } | null;

type PgLikeError = { code?: string; message?: string } | null | undefined;

/** Terjemahkan galat Postgres/PostgREST ke pesan bahasa Indonesia untuk pengguna. */
export function describeDbError(error: PgLikeError, fallback = "Terjadi kesalahan. Coba lagi.") {
  if (!error) return fallback;
  switch (error.code) {
    case "23505":
      return "Data yang sama sudah ada (kode, email, atau NIP sudah dipakai).";
    case "23503":
      return "Data terkait tidak ditemukan atau masih dipakai.";
    case "23514":
      return error.message?.includes("melingkar")
        ? "Hierarki unit tidak boleh melingkar."
        : "Isian tidak memenuhi aturan validasi.";
    case "42501":
      return "Anda tidak berwenang melakukan aksi ini. Pastikan sesi MFA aktif.";
    case "PGRST116":
      return "Data tidak ditemukan.";
    default:
      return fallback;
  }
}

/** Pesan dari RPC kita sudah berbahasa Indonesia; pesan bawaan Postgres diterjemahkan. */
export function describeRpcError(error: PgLikeError, fallback?: string) {
  const msg = error?.message ?? "";
  const isPostgresDefault = /violates|duplicate key|permission denied|row-level security|invalid input/i.test(msg);
  return msg && !isPostgresDefault ? msg : describeDbError(error, fallback);
}
