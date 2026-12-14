import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { safeNextPath } from "@/lib/safe-next";
import { createClient } from "@/lib/supabase/server";

const TYPES = new Set<EmailOtpType>(["invite", "recovery", "email", "email_change", "signup", "magiclink"]);

/**
 * Tautan dari email undangan/lupa kata sandi. Template email Supabase mengarah ke:
 * {{ .SiteURL }}/auth/konfirmasi?token_hash={{ .TokenHash }}&type=invite
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;

  // Alur PKCE (lupa kata sandi dan masuk lewat tautan email): Supabase mengirim ?code=…
  const code = url.searchParams.get("code");
  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      if (type === "invite" || type === "recovery") {
        return NextResponse.redirect(new URL("/auth/atur-sandi", request.url));
      }
      // Masuk lewat tautan email: catat login, lalu wajibkan MFA bila akun memerlukannya.
      const next = safeNextPath(url.searchParams.get("lanjut"));
      await supabase.rpc("log_auth_event", { p_action: "login" });
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      const { data: access } = await supabase.rpc("my_access");
      const mfaRequired = Boolean((access as { mfa_required?: boolean } | null)?.mfa_required);
      const needsMfa = (aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2") || mfaRequired;
      const target = needsMfa ? `/masuk/mfa?lanjut=${encodeURIComponent(next)}` : next;
      return NextResponse.redirect(new URL(target, request.url));
    }
  }

  if (tokenHash && type && TYPES.has(type)) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) {
      const next =
        type === "invite" || type === "recovery"
          ? "/auth/atur-sandi"
          : safeNextPath(url.searchParams.get("lanjut"));
      return NextResponse.redirect(new URL(next, request.url));
    }
  }
  return NextResponse.redirect(new URL("/masuk?tautan=tidak-valid", request.url));
}
