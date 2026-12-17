import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getMeeting } from "@/lib/meeting-data";
import { fmtDate, fmtTime } from "@/lib/meetings";
import { createClient } from "@/lib/supabase/server";
import { AccessRequest, MinutesEditor, SubmitPanel } from "./minutes-editor";
import { DOC_STATUS_META, type MinutesContent, type MinutesState } from "./types";

export const metadata: Metadata = { title: "Notulen" };

export default function NotulenPage({ params }: PageProps<"/rapat/[id]/notulen">) {
  return (
    <Suspense fallback={<p className="text-sm text-slate-500">Memuat…</p>}>
      <Notulen params={params} />
    </Suspense>
  );
}

async function Notulen({ params }: { params: PageProps<"/rapat/[id]/notulen">["params"] }) {
  const { id } = await params;
  const meeting = await getMeeting(id);
  if (!meeting) notFound();
  const supabase = await createClient();
  const { data: stateData } = await supabase.rpc("minutes_state", { p_meeting: id });
  const state = stateData as MinutesState | null;
  if (!state) notFound();

  const header = (
    <div>
      <Link href={`/rapat/${id}`} className="text-sm text-brand-700 hover:underline">
        ← {meeting.title}
      </Link>
      <div className="mt-1 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">Notulen</h1>
        {state.can_view && (
          <span className={`rounded-full px-2 py-0.5 text-xs ${DOC_STATUS_META[state.status].className}`}>
            {DOC_STATUS_META[state.status].label}
            {state.version > 0 && ` · versi ${state.version}`}
          </span>
        )}
      </div>
      <p className="text-sm text-slate-600">
        {meeting.number} · {fmtDate(meeting.start_at)}, {fmtTime(meeting.start_at)} WIB
      </p>
    </div>
  );

  if (!state.can_view) {
    const { data: pending } = await supabase
      .from("access_permissions")
      .select("id, status, created_at")
      .eq("meeting_id", id)
      .eq("scope", "lihat_notulen")
      .in("status", ["diminta", "ditolak"])
      .order("created_at", { ascending: false })
      .limit(1);
    return (
      <div className="space-y-6">
        {header}
        <AccessRequest meetingId={id} pending={pending?.[0]?.status === "diminta"} rejected={pending?.[0]?.status === "ditolak"} />
      </div>
    );
  }

  const { data: minutesData } = await supabase.rpc("get_minutes", { p_meeting: id });
  const minutes = minutesData as { content: MinutesContent; updated_at: string | null };
  const { data: versions } = await supabase
    .from("minutes_versions")
    .select("version, created_at, change_note, author:profiles!minutes_versions_changed_by_fkey(full_name)")
    .eq("meeting_id", id)
    .order("version", { ascending: false });

  const { data: claims } = await supabase.auth.getClaims();
  const isChair = claims?.claims?.sub === meeting.chair_id;
  const notStarted = ["draf", "ditunda", "dibatalkan"].includes(meeting.status);
  const scheduled = meeting.status === "terjadwal";

  return (
    <div className="space-y-6">
      {header}
      {state.status === "disahkan" && (
        <p className="rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          Notulen sudah disahkan.{" "}
          <Link href={`/rapat/${id}/notulen/final`} className="font-medium underline">
            Buka notulen final
          </Link>
        </p>
      )}
      {state.status === "diajukan" && isChair && (
        <p className="rounded-md bg-orange-50 px-4 py-3 text-sm text-orange-900">
          Notulen ini menunggu keputusan Anda.{" "}
          <Link href={`/persetujuan/${id}`} className="font-medium underline">
            Tinjau dan sahkan
          </Link>
        </p>
      )}
      {state.return_note && state.status === "revisi" && (
        <p className="rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span className="font-medium">Catatan revisi:</span> {state.return_note}
        </p>
      )}
      {notStarted && state.can_write && (
        <p className="rounded-md bg-slate-50 px-4 py-3 text-sm text-slate-700">
          Notulen dapat ditulis setelah rapat dijadwalkan (undangan dikirim).
        </p>
      )}
      {scheduled && state.can_write && (
        <p className="rounded-md bg-sky-50 px-4 py-3 text-sm text-sky-900">
          Rapat belum dimulai. Anda sudah bisa menyiapkan draf notulen; draf tersimpan otomatis. Notulen dapat
          diajukan ke Pimpinan Rapat setelah rapat berlangsung dan absensi ditutup.
        </p>
      )}
      <div className="grid gap-6 xl:grid-cols-[1fr_20rem]">
        <MinutesEditor
          meetingId={id}
          initial={minutes.content}
          updatedAt={minutes.updated_at}
          editable={state.editable}
        />
        <aside className="space-y-6">
          {state.can_write && (
            <SubmitPanel
              meetingId={id}
              status={state.status}
              meetingStatus={state.meeting_status}
              missing={state.missing}
            />
          )}
          <section className="card p-5">
            <h2 className="mb-2 font-semibold">Lampiran dan foto</h2>
            <p className="text-sm text-slate-600">
              {state.photo_exempt
                ? `Foto dikecualikan: ${state.photo_exempt_reason}`
                : "Minimal satu foto kegiatan wajib diunggah sebelum notulen diajukan."}
            </p>
            <Link href={`/rapat/${id}/berkas`} className="btn-secondary mt-3 w-full">
              Buka lampiran dan foto
            </Link>
          </section>
          <section className="card p-5">
            <h2 className="mb-2 font-semibold">Riwayat versi</h2>
            {versions && versions.length > 0 ? (
              <ul className="space-y-2 text-sm">
                {versions.map((v) => {
                  const author = (v.author as unknown as { full_name: string } | null)?.full_name;
                  return (
                    <li key={v.version}>
                      <span className="font-medium">Versi {v.version}</span>
                      <span className="block text-xs text-slate-500">
                        {fmtDate(v.created_at)} {fmtTime(v.created_at)} WIB{author && ` · ${author}`}
                      </span>
                      {v.change_note && <span className="block text-xs text-slate-600">{v.change_note}</span>}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">Belum pernah diajukan.</p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
