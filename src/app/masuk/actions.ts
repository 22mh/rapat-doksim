"use server";

import { createClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { safeNextPath } from "@/lib/safe-next";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "@/lib/supabase/env";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Tautan email dikirim dari server dengan alur implicit, bukan PKCE dari browser.
 * PKCE menyimpan verifier di browser peminta, sehingga tautan gagal bila email dibuka
 * di browser lain (mis. diminta di Edge, dibuka di Chrome). Dengan alur implicit, token
 * kembali di fragmen URL dan dibaca AuthLinkHandler di browser mana pun.
 * Supabase hanya mengizinkan redirect ke Redirect URLs yang terdaftar.
 */
function otpClient() {
  return createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false },
  });
}

async function appOrigin() {
  const h = await headers();
  const origin = h.get("origin");
  if (origin && /^https?:\/\/[^/]+$/.test(origin)) return origin;
  const host = h.get("x-forwarded-host") ?? h.get("host");
  return host ? `https://${host}` : "";
}

export async function sendMagicLink(email: string, next: string | null): Promise<void> {
  const clean = email.trim().toLowerCase();
  if (!EMAIL.test(clean)) return;
  const origin = await appOrigin();
  // Pesan di UI selalu sama, jadi galat (akun tidak ada, batas kirim) tidak diteruskan.
  await otpClient().auth.signInWithOtp({
    email: clean,
    options: { shouldCreateUser: false, emailRedirectTo: `${origin}${safeNextPath(next)}` },
  });
}

export type ResetStatus = "terkirim" | "dibatasi" | "tidak_valid";

/**
 * Hasil hanya membedakan batas kirim email (berlaku untuk semua alamat, jadi tidak
 * membocorkan akun) dari selebihnya; email terdaftar atau tidak tetap dijawab sama.
 */
export async function sendPasswordReset(email: string): Promise<ResetStatus> {
  const clean = email.trim().toLowerCase();
  if (!EMAIL.test(clean)) return "tidak_valid";
  const origin = await appOrigin();
  const { error } = await otpClient().auth.resetPasswordForEmail(clean, { redirectTo: `${origin}/auth/atur-sandi` });
  if (error && (error.status === 429 || error.code === "over_email_send_rate_limit")) return "dibatasi";
  return "terkirim";
}
