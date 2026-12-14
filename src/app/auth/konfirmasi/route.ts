import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { safeNextPath } from "@/lib/safe-next";
import { createClient } from "@/lib/supabase/server";

const TYPES = new Set<EmailOtpType>(["invite", "recovery", "email", "email_change", "signup"]);

/**
 * Tautan dari email undangan/lupa kata sandi. Template email Supabase mengarah ke:
 * {{ .SiteURL }}/auth/konfirmasi?token_hash={{ .TokenHash }}&type=invite
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;

  // Alur PKCE (mis. lupa kata sandi dari aplikasi): Supabase mengirim ?code=…
  const code = url.searchParams.get("code");
  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const next = type === "invite" || type === "recovery" ? "/auth/atur-sandi" : safeNextPath(url.searchParams.get("lanjut"));
      return NextResponse.redirect(new URL(next, request.url));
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
