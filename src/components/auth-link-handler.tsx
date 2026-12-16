"use client";

import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * Menangani tautan email Supabase yang memakai template bawaan ({{ .ConfirmationURL }}).
 * Tautan seperti itu kembali ke Site URL dengan hasil di fragmen URL (#access_token=… atau
 * #error=…), yang tidak pernah sampai ke server. Komponen ini membacanya di browser,
 * lalu membersihkan fragmen agar token tidak tertinggal di riwayat.
 */
export function AuthLinkHandler() {
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash || hash.length < 2) return;
    const params = new URLSearchParams(hash.slice(1));

    if (params.get("error") || params.get("error_code")) {
      window.location.replace("/masuk?tautan=tidak-valid");
      return;
    }

    const accessToken = params.get("access_token");
    const refreshToken = params.get("refresh_token");
    if (!accessToken || !refreshToken) return;

    const type = params.get("type");
    history.replaceState(null, "", window.location.pathname + window.location.search);
    const supabase = createClient();
    supabase.auth
      .setSession({ access_token: accessToken, refresh_token: refreshToken })
      .then(async ({ error }) => {
        if (error) {
          window.location.replace("/masuk?tautan=tidak-valid");
          return;
        }
        if (type === "invite" || type === "recovery") {
          window.location.replace("/auth/atur-sandi");
          return;
        }
        // Masuk lewat tautan email: minta MFA bila faktor sudah terpasang; layout aplikasi juga
        // mewajibkan MFA untuk Admin Pusat/SIMRS yang belum memasangnya.
        await supabase.rpc("log_auth_event", { p_action: "login" });
        const next = window.location.pathname.startsWith("/masuk") ? "/" : window.location.pathname;
        const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
        const needsMfa = aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2";
        window.location.replace(needsMfa ? `/masuk/mfa?lanjut=${encodeURIComponent(next)}` : next);
      });
  }, []);

  return null;
}
