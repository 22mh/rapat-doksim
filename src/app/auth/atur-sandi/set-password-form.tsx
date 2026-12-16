"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

export function SetPasswordForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    if (password.length < 12) return setError("Kata sandi minimal 12 karakter.");
    if (password !== form.get("confirm")) return setError("Konfirmasi kata sandi tidak sama.");
    setPending(true);
    setError(null);
    const { error: updateError } = await createClient().auth.updateUser({ password });
    if (updateError) {
      setPending(false);
      setError(
        updateError.code === "same_password"
          ? "Kata sandi baru harus berbeda dari kata sandi lama."
          : updateError.code === "weak_password"
            ? "Kata sandi terlalu lemah. Gunakan campuran huruf besar, huruf kecil, angka, dan simbol."
            : "Gagal menyimpan. Sesi Anda mungkin sudah berakhir; silakan masuk lagi lalu ulangi.",
      );
      return;
    }
    router.replace("/");
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div>
        <label htmlFor="password" className="label">
          Kata sandi baru
        </label>
        <input id="password" name="password" type="password" autoComplete="new-password" minLength={12} required className="input" />
      </div>
      <div>
        <label htmlFor="confirm" className="label">
          Ulangi kata sandi
        </label>
        <input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={12} required className="input" />
      </div>
      {error && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className="btn-primary w-full">
        {pending ? "Menyimpan…" : "Simpan kata sandi"}
      </button>
    </form>
  );
}
