import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionTable, type ActionRow } from "@/components/action-table";
import { PageHeader } from "@/components/page-header";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Tindak lanjut" };

const SCOPES = [
  { value: "saya", label: "Ditugaskan ke saya" },
  { value: "rapat_saya", label: "Dari rapat saya" },
  { value: "semua", label: "Semua yang dapat saya lihat" },
] as const;
const FILTERS = [
  { value: "aktif", label: "Aktif" },
  { value: "terlambat", label: "Terlambat" },
  { value: "selesai", label: "Selesai" },
  { value: "", label: "Semua status" },
] as const;

export default function TindakLanjutPage({ searchParams }: PageProps<"/tindak-lanjut">) {
  return (
    <>
      <PageHeader
        title="Tindak lanjut"
        description="Pantau keputusan rapat sampai tuntas. Tindak lanjut baru dibuat dari halaman rapat oleh notulis atau penyelenggara."
      />
      <Suspense fallback={<p className="text-sm text-slate-500">Memuat…</p>}>
        <List searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function List({ searchParams }: { searchParams: PageProps<"/tindak-lanjut">["searchParams"] }) {
  const params = await searchParams;
  const scope = SCOPES.some((s) => s.value === params.lingkup) ? String(params.lingkup) : "saya";
  const status = typeof params.status === "string" && FILTERS.some((f) => f.value === params.status) ? params.status : "aktif";
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("action_list", { p_scope: scope, p_status: status || null });
  const rows = (data ?? []) as ActionRow[];
  const link = (o: Record<string, string>) => `/tindak-lanjut?${new URLSearchParams({ lingkup: scope, status, ...o })}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-md border border-slate-300 bg-white p-0.5 text-sm">
          {SCOPES.map((s) => (
            <Link
              key={s.value}
              href={link({ lingkup: s.value })}
              className={`rounded px-3 py-1.5 ${scope === s.value ? "bg-brand-600 text-white" : "text-slate-700"}`}
            >
              {s.label}
            </Link>
          ))}
        </div>
        <div className="flex flex-wrap gap-1 text-sm">
          {FILTERS.map((f) => (
            <Link
              key={f.value || "semua"}
              href={link({ status: f.value })}
              className={`rounded-full border px-3 py-1 ${status === f.value ? "border-brand-600 bg-brand-50 text-brand-700" : "border-slate-300 text-slate-600"}`}
            >
              {f.label}
            </Link>
          ))}
        </div>
      </div>
      {error && <p className="text-sm text-red-700">Gagal memuat tindak lanjut.</p>}
      <ActionTable rows={rows} />
    </div>
  );
}
