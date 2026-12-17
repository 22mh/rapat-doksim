import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { fmtDateTime } from "@/lib/meetings";
import { createClient } from "@/lib/supabase/server";
import { DOC_STATUS_META, type MinutesState } from "../rapat/[id]/notulen/types";

export const metadata: Metadata = { title: "Persetujuan" };

type Row = {
  meeting_id: string;
  number: string;
  title: string;
  start_at: string;
  unit_name: string;
  minutes_status: MinutesState["status"];
  version: number;
  submitted_at: string | null;
  submitted_by_name: string | null;
  chair_name: string | null;
  is_mine: boolean;
};

export default function PersetujuanPage({ searchParams }: PageProps<"/persetujuan">) {
  return (
    <>
      <PageHeader
        title="Persetujuan"
        description="Notulen yang menunggu pengesahan Anda sebagai Pimpinan Rapat, dan status notulen rapat yang Anda kelola."
      />
      <Suspense fallback={<p className="text-sm text-slate-500">Memuat…</p>}>
        <Inbox searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Inbox({ searchParams }: { searchParams: PageProps<"/persetujuan">["searchParams"] }) {
  const params = await searchParams;
  const hash = typeof params.hash === "string" ? params.hash.trim() : "";
  const supabase = await createClient();
  const { data } = await supabase.rpc("approval_inbox");
  const rows = (data ?? []) as Row[];
  const waiting = rows.filter((r) => r.is_mine && r.minutes_status === "diajukan");
  const others = rows.filter((r) => !(r.is_mine && r.minutes_status === "diajukan"));

  type Verify = { valid: boolean; number?: string; title?: string; version?: number; approved_at?: string; meeting_id?: string | null };
  const verify: Verify | null = hash
    ? (((await supabase.rpc("verify_document", { p_hash: hash })).data as Verify | null) ?? null)
    : null;

  return (
    <div className="space-y-6">
      <section className="card">
        <h2 className="border-b border-slate-200 px-5 py-3 font-semibold">
          Menunggu pengesahan Anda <span className="text-slate-500">({waiting.length})</span>
        </h2>
        {waiting.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-500">Tidak ada notulen yang menunggu keputusan Anda.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {waiting.map((r) => (
              <li key={r.meeting_id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div>
                  <p className="font-medium">{r.title}</p>
                  <p className="text-xs text-slate-500">
                    {r.number} · {r.unit_name} · versi {r.version}
                    {r.submitted_at && ` · diajukan ${fmtDateTime(r.submitted_at)}`}
                    {r.submitted_by_name && ` oleh ${r.submitted_by_name}`}
                  </p>
                </div>
                <Link href={`/persetujuan/${r.meeting_id}`} className="btn-primary">
                  Tinjau
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card overflow-x-auto">
        <h2 className="border-b border-slate-200 px-5 py-3 font-semibold">Notulen rapat Anda</h2>
        {others.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-500">Belum ada notulen yang diajukan.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2">Rapat</th>
                <th className="px-4 py-2">Pimpinan</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {others.map((r) => (
                <tr key={r.meeting_id}>
                  <td className="px-4 py-2">
                    <p className="font-medium">{r.title}</p>
                    <p className="text-xs text-slate-500">{r.number}</p>
                  </td>
                  <td className="px-4 py-2">{r.chair_name ?? "-"}</td>
                  <td className="px-4 py-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs ${DOC_STATUS_META[r.minutes_status].className}`}>
                      {DOC_STATUS_META[r.minutes_status].label} · v{r.version}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-right">
                    <Link
                      href={r.minutes_status === "disahkan" ? `/rapat/${r.meeting_id}/notulen/final` : `/rapat/${r.meeting_id}/notulen`}
                      className="text-brand-700 hover:underline"
                    >
                      Buka
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card max-w-2xl space-y-3 p-5">
        <h2 className="font-semibold">Verifikasi keaslian notulen final</h2>
        <p className="text-sm text-slate-600">Masukkan hash dokumen yang tercetak di bagian bawah notulen final.</p>
        <form className="flex flex-wrap gap-2" action="/persetujuan">
          <input name="hash" defaultValue={hash} className="input min-w-0 flex-1 font-mono text-xs" placeholder="64 karakter heksadesimal" />
          <button type="submit" className="btn-secondary">
            Periksa
          </button>
        </form>
        {verify &&
          (verify.valid ? (
            <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
              Asli: {verify.number} · {verify.title} · versi {verify.version}, disahkan{" "}
              {verify.approved_at && fmtDateTime(verify.approved_at)}.{" "}
              {verify.meeting_id && (
                <Link href={`/rapat/${verify.meeting_id}/notulen/final`} className="underline">
                  Buka dokumen
                </Link>
              )}
            </p>
          ) : (
            <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
              Hash tidak dikenal. Dokumen mungkin diubah atau bukan notulen final dari aplikasi ini.
            </p>
          ))}
      </section>
    </div>
  );
}
