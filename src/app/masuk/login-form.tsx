"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { safeNextPath } from "@/lib/safe-next";
import { sendMagicLink } from "./actions";

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNextPath(params.get("lanjut"));
  const [error, setError] = useState<string | null>(
    params.get("nonaktif")
      ? "Akun Anda nonaktif. Hubungi Admin Pusat."
      : params.get("tautan") === "browser-lain"
        ? "Tautan harus dibuka di browser yang sama dengan tempat Anda memintanya. Minta tautan baru dari browser ini."
        : params.get("tautan")
          ? "Tautan tidak valid atau sudah kedaluwarsa. Minta tautan baru lewat \"Lupa kata sandi\"."
        : null,
  );
  const [pending, setPending] = useState(false);
  const [mode, setMode] = useState<"sandi" | "tautan">("sandi");
  const [linkSent, setLinkSent] = useState(false);

  async function onSendLink(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim();
    // Hanya akun yang sudah ada (shouldCreateUser: false). Pesan selalu sama agar tidak
    // membocorkan email mana yang terdaftar. MFA tetap ditegakkan setelah tautan dibuka.
    await sendMagicLink(email, next);
    setLinkSent(true);
    setPending(false);
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    const form = new FormData(event.currentTarget);
    const supabase = createClient();

    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: String(form.get("email") ?? "").trim(),
      password: String(form.get("password") ?? ""),
    });
    if (signInError) {
      setPending(false);
      setError("Email atau kata sandi salah, atau akun belum aktif.");
      return;
    }

    await supabase.rpc("log_auth_event", { p_action: "login" });

    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    const { data: access } = await supabase.rpc("my_access");
    const mfaRequired = Boolean((access as { mfa_required?: boolean } | null)?.mfa_required);
    const needsMfa =
      (aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2") || mfaRequired;

    const target = needsMfa ? `/masuk/mfa?lanjut=${encodeURIComponent(next)}` : next;
    router.replace(target);
    router.refresh();
  }

  if (mode === "tautan") {
    if (linkSent) {
      return (
        <div className="space-y-4 text-sm text-slate-700">
          <p>
            Jika email terdaftar, tautan masuk sudah dikirim. Buka tautan itu dalam 1 jam, boleh dari
            browser atau perangkat mana pun. Admin Pusat dan Petugas SIMRS tetap diminta kode verifikasi dua langkah.
          </p>
          <button
            type="button"
            className="btn-secondary w-full"
            onClick={() => {
              setLinkSent(false);
              setMode("sandi");
            }}
          >
            Kembali ke halaman masuk
          </button>
        </div>
      );
    }
    return (
      <form onSubmit={onSendLink} className="space-y-4">
        <div>
          <label htmlFor="email-tautan" className="label">
            Email
          </label>
          <input id="email-tautan" name="email" type="email" autoComplete="username" required className="input" />
        </div>
        {error && (
          <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}
        <button type="submit" disabled={pending} className="btn-primary w-full">
          {pending ? "Mengirim…" : "Kirim tautan masuk"}
        </button>
        <button
          type="button"
          onClick={() => setMode("sandi")}
          className="block w-full text-center text-sm text-brand-700 hover:underline"
        >
          Masuk dengan kata sandi
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div>
        <label htmlFor="email" className="label">
          Email
        </label>
        <input id="email" name="email" type="email" autoComplete="username" required className="input" />
      </div>
      <div>
        <label htmlFor="password" className="label">
          Kata sandi
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className="input"
        />
      </div>
      {error && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className="btn-primary w-full">
        {pending ? "Memproses…" : "Masuk"}
      </button>
      <button
        type="button"
        onClick={() => {
          setError(null);
          setMode("tautan");
        }}
        className="btn-secondary w-full"
      >
        Masuk tanpa kata sandi (tautan email)
      </button>
      <Link href="/masuk/lupa" className="block text-center text-sm text-brand-700 hover:underline">
        Lupa kata sandi?
      </Link>
      <p className="border-t border-slate-100 pt-4 text-center text-sm text-slate-600">
        Belum punya akun?{" "}
        <Link href="/masuk/daftar" className="font-medium text-brand-700 hover:underline">
          Daftar akun
        </Link>
      </p>
    </form>
  );
}
