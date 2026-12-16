import type { EmailOtpType, SupabaseClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { safeNextPath } from "@/lib/safe-next";
import { createClient } from "@/lib/supabase/server";

const TYPES = new Set<EmailOtpType>(["invite", "recovery", "email", "email_change", "signup", "magiclink"]);

/**
 * Tautan dari email Supabase. Dua bentuk didukung:
 * 1. token_hash (disarankan, bisa dibuka di browser/perangkat mana pun). Template email:
 *    {{ .SiteURL }}/auth/konfirmasi?token_hash={{ .TokenHash }}&type=magiclink
 *    (type: invite, recovery, magiclink, email_change, signup)
 * 2. ?code= (PKCE, template bawaan). Hanya berhasil di browser yang meminta tautan.
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  const code = url.searchParams.get("code");
  const supabase = await createClient();

  if (tokenHash && type && TYPES.has(type)) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) return afterSignIn(supabase, request, type);
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return afterSignIn(supabase, request, type);
    // Verifier PKCE disimpan di browser peminta; tautan dibuka di browser lain.
    if (error.code === "bad_code_verifier" || error.code === "flow_state_not_found") {
      return NextResponse.redirect(new URL("/masuk?tautan=browser-lain", request.url));
    }
  }
  return NextResponse.redirect(new URL("/masuk?tautan=tidak-valid", request.url));
}

async function afterSignIn(supabase: SupabaseClient, request: NextRequest, type: EmailOtpType | null) {
  if (type === "invite" || type === "recovery") {
    return NextResponse.redirect(new URL("/auth/atur-sandi", request.url));
  }
  // Masuk lewat tautan email: catat login, lalu wajibkan MFA bila akun memerlukannya.
  const next = safeNextPath(request.nextUrl.searchParams.get("lanjut"));
  await supabase.rpc("log_auth_event", { p_action: "login" });
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  const { data: access } = await supabase.rpc("my_access");
  const mfaRequired = Boolean((access as { mfa_required?: boolean } | null)?.mfa_required);
  const needsMfa = (aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2") || mfaRequired;
  const target = needsMfa ? `/masuk/mfa?lanjut=${encodeURIComponent(next)}` : next;
  return NextResponse.redirect(new URL(target, request.url));
}
