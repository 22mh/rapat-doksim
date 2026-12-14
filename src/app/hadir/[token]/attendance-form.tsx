"use client";

import { useEffect, useState } from "react";
import { fmtDate, fmtTime } from "@/lib/meetings";
import { SignaturePad } from "./signature-pad";

type Info = {
  title: string;
  start_at: string;
  end_at: string;
  location: string;
  personal: boolean;
  name: string | null;
  org: string | null;
  position: string | null;
};

const MESSAGES: Record<string, string> = {
  TOKEN_TIDAK_VALID: "Link absensi tidak dikenal. Periksa kembali link yang Anda terima.",
  TOKEN_DICABUT: "Link absensi ini sudah dicabut oleh penyelenggara.",
  TOKEN_BELUM_BERLAKU: "Absensi belum dibuka. Silakan buka kembali menjelang rapat dimulai.",
  TOKEN_KEDALUWARSA: "Masa berlaku link absensi sudah habis.",
  TOKEN_HABIS: "Link absensi ini sudah dipakai sesuai batasnya.",
  ABSENSI_DITUTUP: "Absensi rapat ini sudah ditutup.",
  TANDA_TANGAN_WAJIB: "Bubuhkan tanda tangan terlebih dahulu.",
  NAMA_WAJIB: "Nama lengkap wajib diisi.",
  INSTANSI_WAJIB: "Instansi wajib diisi.",
  EMAIL_TIDAK_VALID: "Format email tidak valid.",
  ISIAN_TERLALU_PANJANG: "Isian terlalu panjang.",
  SUDAH_HADIR: "Kehadiran Anda sudah tercatat sebelumnya.",
  TERLALU_SERING: "Terlalu banyak percobaan. Tunggu beberapa menit lalu coba lagi.",
};
const describe = (code?: string) => (code && MESSAGES[code]) || "Terjadi gangguan. Coba lagi beberapa saat lagi.";

export function AttendanceForm({ token, endpoint, apiKey }: { token: string; endpoint: string; apiKey: string }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signature, setSignature] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<{ status: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const call = async () => {
      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json", apikey: apiKey },
          body: JSON.stringify({ action: "info", token }),
        });
        const body = await res.json();
        if (cancelled) return;
        if (!res.ok) setFatal(describe(body?.error));
        else setInfo(body as Info);
      } catch {
        if (!cancelled) setFatal(describe());
      }
    };
    call();
    return () => {
      cancelled = true;
    };
  }, [endpoint, apiKey, token]);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    if (!signature) {
      setError(MESSAGES.TANDA_TANGAN_WAJIB);
      return;
    }
    const fd = new FormData(e.currentTarget);
    setSubmitting(true);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: apiKey },
        body: JSON.stringify({
          action: "submit",
          token,
          name: fd.get("name") ?? "",
          org: fd.get("org") ?? "",
          position: fd.get("position") ?? "",
          email: fd.get("email") ?? "",
          phone: fd.get("phone") ?? "",
          signature,
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        if (res.status === 410) setFatal(describe(body?.error));
        else setError(describe(body?.error));
      } else {
        setDone(body);
      }
    } catch {
      setError(describe());
    } finally {
      setSubmitting(false);
    }
  }

  if (fatal) {
    return (
      <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
        {fatal}
      </p>
    );
  }
  if (!info) return <p className="text-sm text-slate-500">Memuat…</p>;

  const meetingInfo = (
    <div className="mb-4 rounded-md bg-slate-50 p-3 text-sm">
      <p className="font-medium">{info.title}</p>
      <p className="text-slate-600">
        {fmtDate(info.start_at)}, {fmtTime(info.start_at)}–{fmtTime(info.end_at)} WIB
      </p>
      <p className="text-slate-600">{info.location}</p>
    </div>
  );

  if (done) {
    return (
      <div>
        {meetingInfo}
        <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          Terima kasih. Kehadiran Anda tercatat{done.status === "terlambat" ? " (terlambat)" : ""}. Halaman ini boleh
          ditutup.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      {meetingInfo}
      {info.personal ? (
        <p className="text-sm">
          Atas nama <span className="font-medium">{info.name}</span>
        </p>
      ) : (
        <div>
          <label htmlFor="name" className="label">
            Nama lengkap
          </label>
          <input id="name" name="name" required minLength={2} maxLength={150} autoComplete="name" className="input" />
        </div>
      )}
      <div>
        <label htmlFor="org" className="label">
          Instansi
        </label>
        <input
          id="org"
          name="org"
          required={!info.personal}
          maxLength={200}
          defaultValue={info.org ?? ""}
          autoComplete="organization"
          className="input"
        />
      </div>
      <div>
        <label htmlFor="position" className="label">
          Jabatan
        </label>
        <input id="position" name="position" maxLength={150} defaultValue={info.position ?? ""} className="input" />
      </div>
      {!info.personal && (
        <div>
          <label htmlFor="email" className="label">
            Email (opsional)
          </label>
          <input id="email" name="email" type="email" maxLength={200} autoComplete="email" className="input" />
        </div>
      )}
      <div>
        <label htmlFor="phone" className="label">
          Nomor telepon (opsional)
        </label>
        <input id="phone" name="phone" type="tel" maxLength={30} autoComplete="tel" className="input" />
      </div>
      <SignaturePad onChange={setSignature} />
      {error && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <button type="submit" disabled={submitting} className="btn-primary w-full">
        {submitting ? "Menyimpan…" : "Saya hadir"}
      </button>
      <p className="text-xs text-slate-500">
        Data Anda hanya dipakai untuk daftar hadir rapat ini.
      </p>
    </form>
  );
}
