"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { safeNextPath } from "@/lib/safe-next";

type Mode =
  | { kind: "loading" }
  | { kind: "enroll"; factorId: string; qr: string; secret: string }
  | { kind: "challenge"; factorId: string }
  | { kind: "error"; message: string };

export function MfaForm() {
  const router = useRouter();
  const next = safeNextPath(useSearchParams().get("lanjut"));
  const [mode, setMode] = useState<Mode>({ kind: "loading" });
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;

    (async () => {
      const { data, error: listError } = await supabase.auth.mfa.listFactors();
      if (cancelled) return;
      if (listError) {
        setMode({ kind: "error", message: "Sesi berakhir. Silakan masuk kembali." });
        return;
      }
      const verified = data.totp.find((f) => f.status === "verified");
      if (verified) {
        setMode({ kind: "challenge", factorId: verified.id });
        return;
      }
      // Bersihkan pendaftaran lama yang belum selesai, lalu daftarkan baru.
      for (const f of data.all.filter((f) => f.status === "unverified")) {
        await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
      const { data: enrolled, error: enrollError } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "Aplikasi autentikator",
      });
      if (cancelled) return;
      if (enrollError || !enrolled) {
        setMode({ kind: "error", message: "Gagal menyiapkan MFA. Hubungi Admin Pusat." });
        return;
      }
      setMode({
        kind: "enroll",
        factorId: enrolled.id,
        qr: enrolled.totp.qr_code,
        secret: enrolled.totp.secret,
      });
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mode.kind !== "enroll" && mode.kind !== "challenge") return;
    setPending(true);
    setError(null);
    const code = String(new FormData(event.currentTarget).get("code") ?? "").replace(/\s/g, "");
    const supabase = createClient();
    const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
      factorId: mode.factorId,
      code,
    });
    if (verifyError) {
      setPending(false);
      setError("Kode tidak valid atau sudah kedaluwarsa. Coba kode terbaru.");
      return;
    }
    await supabase.rpc("log_auth_event", { p_action: "mfa" });
    router.replace(next);
    router.refresh();
  }

  if (mode.kind === "loading") {
    return <p className="text-sm text-slate-600">Menyiapkan verifikasi…</p>;
  }
  if (mode.kind === "error") {
    return (
      <div className="space-y-4">
        <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{mode.message}</p>
        <a href="/masuk" className="btn-secondary w-full">
          Kembali ke halaman masuk
        </a>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {mode.kind === "enroll" ? (
        <div className="space-y-3 text-sm text-slate-700">
          <p>
            Pindai kode QR ini dengan aplikasi autentikator (Google Authenticator, Microsoft
            Authenticator, atau sejenis), lalu masukkan 6 digit kode yang muncul.
          </p>
          {/* eslint-disable-next-line @next/next/no-img-element -- QR berupa data URI SVG dari Supabase */}
          <img src={mode.qr} alt="Kode QR untuk aplikasi autentikator" className="mx-auto h-44 w-44" />
          <p className="break-all rounded bg-slate-100 px-2 py-1 font-mono text-xs">
            Kode manual: {mode.secret}
          </p>
        </div>
      ) : (
        <p className="text-sm text-slate-700">
          Masukkan 6 digit kode dari aplikasi autentikator Anda.
        </p>
      )}
      <div>
        <label htmlFor="code" className="label">
          Kode verifikasi
        </label>
        <input
          id="code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9 ]{6,7}"
          required
          className="input text-center font-mono text-lg tracking-widest"
        />
      </div>
      {error && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className="btn-primary w-full">
        {pending ? "Memverifikasi…" : "Verifikasi"}
      </button>
    </form>
  );
}
