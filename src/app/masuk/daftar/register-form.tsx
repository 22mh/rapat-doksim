"use client";

import Link from "next/link";
import { useActionState } from "react";
import { FormMessage } from "@/components/form-message";
import { requestAccount } from "./actions";

export type UnitOption = { id: string; label: string };

export function RegisterForm({ units }: { units: UnitOption[] }) {
  const [state, action, pending] = useActionState(requestAccount, null);

  if (state?.ok) {
    return (
      <div className="space-y-4">
        <FormMessage state={state} />
        <Link href="/masuk" className="btn-secondary w-full">
          Kembali ke halaman masuk
        </Link>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-4">
      <div>
        <label htmlFor="reg-name" className="label">
          Nama lengkap
        </label>
        <input id="reg-name" name="full_name" required maxLength={120} autoComplete="name" className="input" />
      </div>
      <div>
        <label htmlFor="reg-email" className="label">
          Email
        </label>
        <input id="reg-email" name="email" type="email" required maxLength={254} autoComplete="email" className="input" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="reg-nip" className="label">
            NIP <span className="font-normal text-slate-400">(opsional)</span>
          </label>
          <input id="reg-nip" name="nip" maxLength={40} className="input" />
        </div>
        <div>
          <label htmlFor="reg-jabatan" className="label">
            Jabatan
          </label>
          <input id="reg-jabatan" name="jabatan" maxLength={120} className="input" />
        </div>
      </div>
      <div>
        <label htmlFor="reg-phone" className="label">
          Nomor HP / WhatsApp
        </label>
        <input id="reg-phone" name="phone" inputMode="tel" maxLength={20} placeholder="08xx…" className="input" />
      </div>
      <div>
        <label htmlFor="reg-unit" className="label">
          Unit kerja
        </label>
        <select id="reg-unit" name="unit_id" required defaultValue="" className="input">
          <option value="" disabled>
            Pilih unit…
          </option>
          {units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="reg-note" className="label">
          Keterangan <span className="font-normal text-slate-400">(opsional)</span>
        </label>
        <textarea
          id="reg-note"
          name="note"
          rows={2}
          maxLength={500}
          placeholder="Mis. peran yang dibutuhkan: penyelenggara atau notulis"
          className="input"
        />
      </div>
      <FormMessage state={state} />
      <button type="submit" disabled={pending} className="btn-primary w-full">
        {pending ? "Mengirim…" : "Kirim permohonan akun"}
      </button>
      <Link href="/masuk" className="block text-center text-sm text-brand-700 hover:underline">
        Sudah punya akun? Masuk
      </Link>
    </form>
  );
}
