import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthFrame } from "@/components/auth-frame";
import { createClient } from "@/lib/supabase/server";
import { sortAsTree, type Unit } from "@/lib/units";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: "Daftar akun" };

export default function DaftarPage() {
  return (
    <AuthFrame
      title="Daftar akun"
      subtitle="Untuk pegawai RSWN. Akun aktif setelah disetujui Admin Pusat."
    >
      <Suspense fallback={<p className="text-sm text-slate-500">Memuat…</p>}>
        <Form />
      </Suspense>
    </AuthFrame>
  );
}

async function Form() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("registration_units");
  if (error) return <p className="text-sm text-red-700">Gagal memuat daftar unit. Coba lagi nanti.</p>;
  const units = sortAsTree((data ?? []) as Unit[]).map((u) => ({
    id: u.id,
    label: `${"— ".repeat(u.depth)}${u.name}`,
  }));
  return <RegisterForm units={units} />;
}
