import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthFrame } from "@/components/auth-frame";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Masuk" };

export default function MasukPage() {
  return (
    <AuthFrame title="Masuk ke Dokumentasi Rapat" subtitle="Gunakan akun yang diberikan Admin Pusat.">
      <Suspense>
        <LoginForm />
      </Suspense>
    </AuthFrame>
  );
}
