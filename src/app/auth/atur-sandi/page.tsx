import type { Metadata } from "next";
import { AuthFrame } from "@/components/auth-frame";
import { SetPasswordForm } from "./set-password-form";

export const metadata: Metadata = { title: "Atur kata sandi" };

export default function AturSandiPage() {
  return (
    <AuthFrame title="Atur kata sandi" subtitle="Minimal 12 karakter. Jangan gunakan kata sandi yang sama dengan sistem lain.">
      <SetPasswordForm />
    </AuthFrame>
  );
}
