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
    createClient()
      .auth.setSession({ access_token: accessToken, refresh_token: refreshToken })
      .then(({ error }) => {
        if (error) {
          window.location.replace("/masuk?tautan=tidak-valid");
          return;
        }
        window.location.replace(type === "invite" || type === "recovery" ? "/auth/atur-sandi" : "/");
      });
  }, []);

  return null;
}
