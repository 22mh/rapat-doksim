import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { MinutesView, type MinutesBody } from "@/components/minutes-view";
import { getMeeting } from "@/lib/meeting-data";
import { fmtDate, fmtTime } from "@/lib/meetings";
import { createClient } from "@/lib/supabase/server";
import type { MinutesState } from "../../rapat/[id]/notulen/types";
import { DecisionForm } from "../decision-form";

export const metadata: Metadata = { title: "Tinjau notulen" };

export default function TinjauPage({ params }: PageProps<"/persetujuan/[id]">) {
  return (
    <Suspense fallback={<p className="text-sm text-slate-500">Memuat…</p>}>
      <Review params={params} />
    </Suspense>
  );
}

async function Review({ params }: { params: PageProps<"/persetujuan/[id]">["params"] }) {
  const { id } = await params;
  const meeting = await getMeeting(id);
  if (!meeting) notFound();
  const supabase = await createClient();
  const [{ data: stateData }, { data: minutesData }, { data: claims }, { data: history }] = await Promise.all([
    supabase.rpc("minutes_state", { p_meeting: id }),
    supabase.rpc("get_minutes", { p_meeting: id }),
    supabase.auth.getClaims(),
    supabase
      .from("minutes_approvals")
      .select("id, version, decision, note, decided_at")
      .eq("meeting_id", id)
      .order("decided_at", { ascending: false }),
  ]);
  const state = stateData as MinutesState | null;
  if (!state?.can_view || !minutesData) notFound();
  const content = (minutesData as { content: MinutesBody }).content;
  const isChair = claims?.claims?.sub === meeting.chair_id;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/persetujuan" className="text-sm text-brand-700 hover:underline">
          ← Persetujuan
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">{meeting.title}</h1>
        <p className="text-sm text-slate-600">
          {meeting.number} · {fmtDate(meeting.start_at)}, {fmtTime(meeting.start_at)} WIB · notulen versi {state.version}
        </p>
      </div>
      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <article className="card p-6">
          <MinutesView content={content} />
        </article>
        <aside className="space-y-6">
          {isChair && state.status === "diajukan" ? (
            <DecisionForm meetingId={id} />
          ) : (
            <section className="card p-5 text-sm text-slate-600">
              {state.status === "disahkan"
                ? "Notulen ini sudah disahkan."
                : isChair
                  ? "Notulen tidak sedang menunggu pengesahan."
                  : "Hanya Pimpinan Rapat yang dapat mengesahkan notulen ini."}
            </section>
          )}
          <section className="card p-5">
            <Link href={`/rapat/${id}/berkas`} className="btn-secondary w-full">
              Lihat lampiran dan foto
            </Link>
          </section>
          {history && history.length > 0 && (
            <section className="card p-5">
              <h2 className="mb-2 font-semibold">Riwayat keputusan</h2>
              <ul className="space-y-2 text-sm">
                {history.map((h) => (
                  <li key={h.id}>
                    <span className="font-medium">
                      Versi {h.version}: {h.decision === "disahkan" ? "disahkan" : "dikembalikan"}
                    </span>
                    <span className="block text-xs text-slate-500">
                      {fmtDate(h.decided_at)} {fmtTime(h.decided_at)} WIB
                    </span>
                    {h.note && <span className="block text-xs text-slate-600">{h.note}</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
