"use client";

import Link from "next/link";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

export function ForgotForm() {
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim();
    // Selalu tampilkan pesan yang sama agar tidak membocorkan email mana yang terdaftar.
    await createClient().auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/konfirmasi?type=recovery`,
    });
    setSent(true);
    setPending(false);
  }

  if (sent) {
    return (
      <div className="space-y-4 text-sm text-slate-700">
        <p>Jika email terdaftar, tautan atur ulang kata sandi sudah dikirim. Periksa kotak masuk Anda.</p>
        <Link href="/masuk" className="btn-secondary w-full">
          Kembali ke halaman masuk
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div>
        <label htmlFor="email" className="label">
          Email
        </label>
        <input id="email" name="email" type="email" required className="input" />
      </div>
      <button type="submit" disabled={pending} className="btn-primary w-full">
        {pending ? "Mengirim…" : "Kirim tautan"}
      </button>
      <Link href="/masuk" className="block text-center text-sm text-brand-700 hover:underline">
        Kembali
      </Link>
    </form>
  );
}
