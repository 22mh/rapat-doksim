import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthFrame } from "@/components/auth-frame";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "@/lib/supabase/env";
import { AttendanceForm } from "./attendance-form";

export const metadata: Metadata = {
  title: "Daftar hadir",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function HadirPage({ params }: PageProps<"/hadir/[token]">) {
  return (
    <AuthFrame title="Daftar hadir rapat" subtitle="Isi data diri Anda untuk mencatat kehadiran.">
      <Suspense fallback={<p className="text-sm text-slate-500">Memuat…</p>}>
        <Form params={params} />
      </Suspense>
    </AuthFrame>
  );
}

async function Form({ params }: { params: PageProps<"/hadir/[token]">["params"] }) {
  const { token } = await params;
  return (
    <AttendanceForm
      token={token}
      endpoint={`${SUPABASE_URL}/functions/v1/attendance-public`}
      apiKey={SUPABASE_PUBLISHABLE_KEY}
    />
  );
}
