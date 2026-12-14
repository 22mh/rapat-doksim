"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { safeNextPath } from "@/lib/safe-next";

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNextPath(params.get("lanjut"));
  const [error, setError] = useState<string | null>(
    params.get("nonaktif")
      ? "Akun Anda nonaktif. Hubungi Admin Pusat."
      : params.get("tautan")
        ? "Tautan tidak valid atau sudah kedaluwarsa. Minta tautan baru lewat \"Lupa kata sandi\"."
        : null,
  );
  const [pending, setPending] = useState(false);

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
      <Link href="/masuk/lupa" className="block text-center text-sm text-brand-700 hover:underline">
        Lupa kata sandi?
      </Link>
    </form>
  );
}
