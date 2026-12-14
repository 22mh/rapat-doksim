import type { Metadata } from "next";
import { AuthFrame } from "@/components/auth-frame";
import { ForgotForm } from "./forgot-form";

export const metadata: Metadata = { title: "Lupa kata sandi" };

export default function LupaPage() {
  return (
    <AuthFrame title="Lupa kata sandi" subtitle="Kami kirim tautan untuk mengatur ulang kata sandi.">
      <ForgotForm />
    </AuthFrame>
  );
}
