import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BrandLogos, INSTANSI, RUMAH_SAKIT } from "@/components/brand";
import { MinutesView, type MinutesBody } from "@/components/minutes-view";
import { canManageMeeting } from "@/lib/meeting-data";
import { MEETING_TYPE_LABEL, fmtDate, fmtDateTime, fmtTime, type MeetingType } from "@/lib/meetings";
import { createClient } from "@/lib/supabase/server";
import { ArchiveButton, PrintButton } from "./final-actions";

export const metadata: Metadata = { title: "Notulen final" };

type FinalDoc = {
  number: string;
  title: string;
  type: MeetingType;
  security_class: "terbuka" | "rahasia";
  start_at: string;
  end_at: string;
  location: string;
  unit_name: string;
  organizer_name: string | null;
  notulis_name: string | null;
  chair_name: string | null;
  chair_jabatan: string | null;
  version: number;
  content: MinutesBody;
  document_hash: string;
  signature_provider: string;
  approved_at: string;
  attendance: { name: string; unit: string | null; status: string | null }[];
};

const ATT: Record<string, string> = { hadir: "Hadir", terlambat: "Terlambat", izin: "Izin", tidak_hadir: "Tidak hadir" };

export default function FinalPage({ params }: PageProps<"/rapat/[id]/notulen/final">) {
  return (
    <Suspense fallback={<p className="text-sm text-slate-500">Memuat…</p>}>
      <Final params={params} />
    </Suspense>
  );
}

async function Final({ params }: { params: PageProps<"/rapat/[id]/notulen/final">["params"] }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("final_document", { p_meeting: id, p_mode: "view" });
  if (error) notFound();
  const doc = data as FinalDoc | null;
  const [{ data: meta }, manage] = await Promise.all([
    supabase.from("meetings").select("status").eq("id", id).maybeSingle(),
    canManageMeeting(id),
  ]);

  if (!doc) {
    return (
      <div className="card max-w-xl p-6 text-sm text-slate-700">
        Notulen rapat ini belum disahkan.{" "}
        <Link href={`/rapat/${id}/notulen`} className="text-brand-700 underline">
          Buka notulen
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/rapat/${id}`} className="text-sm text-brand-700 hover:underline">
          ← Kembali ke rapat
        </Link>
        <div className="flex flex-wrap items-start gap-2">
          {manage && meta?.status === "final" && <ArchiveButton meetingId={id} />}
          <PrintButton meetingId={id} />
        </div>
      </div>

      <article className="card mx-auto max-w-4xl p-8 print:max-w-none print:border-0 print:p-0 print:shadow-none">
        <header className="flex items-center gap-4 border-b-2 border-brand-700 pb-4">
          <BrandLogos size="md" />
          <div className="leading-tight">
            <p className="text-sm text-slate-600">{INSTANSI}</p>
            <p className="text-lg font-semibold text-brand-700">{RUMAH_SAKIT}</p>
            <p className="text-xs text-slate-500">{doc.unit_name}</p>
          </div>
          {doc.security_class === "rahasia" && (
            <span className="ml-auto rounded border-2 border-red-600 px-2 py-1 text-sm font-bold text-red-600">RAHASIA</span>
          )}
        </header>

        <h1 className="mt-6 text-center text-xl font-semibold uppercase">Notulen Rapat</h1>
        <p className="text-center text-sm text-slate-600">Nomor: {doc.number}</p>

        <dl className="mt-6 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[9rem_1fr]">
          <dt className="text-slate-500">Perihal</dt>
          <dd className="font-medium">{doc.title}</dd>
          <dt className="text-slate-500">Jenis rapat</dt>
          <dd>{MEETING_TYPE_LABEL[doc.type]}</dd>
          <dt className="text-slate-500">Hari, tanggal</dt>
          <dd>{fmtDate(doc.start_at)}</dd>
          <dt className="text-slate-500">Waktu</dt>
          <dd>
            {fmtTime(doc.start_at)}–{fmtTime(doc.end_at)} WIB
          </dd>
          <dt className="text-slate-500">Tempat</dt>
          <dd>{doc.location}</dd>
          <dt className="text-slate-500">Pimpinan Rapat</dt>
          <dd>{doc.chair_name ?? "-"}</dd>
          <dt className="text-slate-500">Notulis</dt>
          <dd>{doc.notulis_name ?? "-"}</dd>
        </dl>

        <div className="mt-8">
          <MinutesView content={doc.content} />
        </div>

        <section className="mt-8 break-inside-avoid">
          <h3 className="mb-2 font-semibold">Daftar hadir</h3>
          <table className="w-full border border-slate-300 text-sm">
            <thead className="bg-slate-50 text-left">
              <tr>
                <th className="w-10 border border-slate-300 px-2 py-1">No</th>
                <th className="border border-slate-300 px-2 py-1">Nama</th>
                <th className="border border-slate-300 px-2 py-1">Unit / instansi</th>
                <th className="border border-slate-300 px-2 py-1">Kehadiran</th>
              </tr>
            </thead>
            <tbody>
              {doc.attendance.map((a, i) => (
                <tr key={i}>
                  <td className="border border-slate-300 px-2 py-1">{i + 1}</td>
                  <td className="border border-slate-300 px-2 py-1">{a.name}</td>
                  <td className="border border-slate-300 px-2 py-1">{a.unit ?? "-"}</td>
                  <td className="border border-slate-300 px-2 py-1">{a.status ? ATT[a.status] ?? a.status : "Tidak hadir"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="mt-10 flex justify-end break-inside-avoid">
          <div className="w-72 text-sm">
            <p>Disahkan secara elektronik,</p>
            <p>Pimpinan Rapat</p>
            <div className="my-3 rounded border border-emerald-600 px-3 py-2 text-xs text-emerald-800">
              Ditandatangani elektronik pada {fmtDateTime(doc.approved_at)} WIB
            </div>
            <p className="font-semibold">{doc.chair_name}</p>
            {doc.chair_jabatan && <p className="text-slate-600">{doc.chair_jabatan}</p>}
          </div>
        </section>

        <footer className="mt-10 border-t border-slate-300 pt-3 text-[11px] leading-relaxed text-slate-500">
          <p>
            Versi notulen {doc.version}. Hash dokumen (SHA-256):{" "}
            <span className="break-all font-mono">{doc.document_hash}</span>
          </p>
          <p>
            Keaslian dapat diperiksa di menu Persetujuan › Verifikasi. Tanda tangan:{" "}
            {doc.signature_provider === "internal" ? "tanda tangan elektronik internal aplikasi" : doc.signature_provider}.
          </p>
        </footer>
      </article>
    </div>
  );
}
