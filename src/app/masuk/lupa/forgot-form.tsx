"use client";

import Link from "next/link";
import { useState } from "react";
import { sendPasswordReset, type ResetStatus } from "../actions";

export function ForgotForm() {
  const [sent, setSent] = useState<ResetStatus | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim();
    // Selalu tampilkan pesan yang sama agar tidak membocorkan email mana yang terdaftar.
    setSent(await sendPasswordReset(email));
    setPending(false);
  }

  if (sent === "dibatasi") {
    return (
      <div className="space-y-4 text-sm text-slate-700">
        <p role="alert" className="rounded-md bg-amber-50 px-3 py-2 text-amber-900">
          Pengiriman email sedang dibatasi karena terlalu banyak permintaan. Coba lagi sekitar 1 jam lagi, atau
          hubungi Admin Pusat. Admin dapat membuatkan tautan atur ulang kata sandi dan mengirimkannya lewat WhatsApp.
        </p>
        <Link href="/masuk" className="btn-secondary w-full">
          Kembali ke halaman masuk
        </Link>
      </div>
    );
  }

  if (sent) {
    return (
      <div className="space-y-4 text-sm text-slate-700">
        <p>
          Jika email terdaftar, tautan atur ulang kata sandi sudah dikirim. Periksa kotak masuk dan folder spam. Tautan
          berlaku 1 jam.
        </p>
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
