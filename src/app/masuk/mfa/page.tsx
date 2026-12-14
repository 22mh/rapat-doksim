import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthFrame } from "@/components/auth-frame";
import { MfaForm } from "./mfa-form";

export const metadata: Metadata = { title: "Verifikasi dua langkah" };

export default function MfaPage() {
  return (
    <AuthFrame
      title="Verifikasi dua langkah"
      subtitle="Wajib untuk Admin Pusat dan Petugas SIMRS."
    >
      <Suspense>
        <MfaForm />
      </Suspense>
    </AuthFrame>
  );
}
