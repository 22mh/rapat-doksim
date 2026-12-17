import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminGate } from "@/components/admin-gate";
import { PageHeader } from "@/components/page-header";
import { fmtDateTime } from "@/lib/meetings";
import { createClient } from "@/lib/supabase/server";
import { DestructionDecision, DestructionRequest } from "../archive-forms";

export const metadata: Metadata = { title: "Pemusnahan arsip" };

type Candidate = { id: string; number: string; title: string; start_at: string; destroy_eligible_at: string };
type Req = {
  id: string;
  meeting_number: string;
  meeting_title: string;
  reason: string;
  status: string;
  requested_by_name: string | null;
  requested_at: string;
  decided_by_name: string | null;
  decided_at: string | null;
  decision_note: string | null;
  can_decide: boolean;
};

const STATUS_LABEL: Record<string, string> = { diminta: "Menunggu persetujuan", disetujui: "Disetujui", ditolak: "Ditolak" };

export default function PemusnahanPage() {
  return (
    <>
      <PageHeader
        title="Pemusnahan arsip"
        description="Diusulkan oleh SIMRS atau Admin Pusat setelah masa retensi berakhir, lalu disetujui Admin Pusat lain. Semua langkah tercatat di audit log."
      />
      <Suspense fallback={<p className="text-sm text-slate-500">Memuat…</p>}>
        <AdminGate allowSimrs>{() => <Destruction />}</AdminGate>
      </Suspense>
    </>
  );
}

async function Destruction() {
  const supabase = await createClient();
  const [{ data: cand }, { data: reqs }] = await Promise.all([
    supabase.rpc("destruction_candidates"),
    supabase.rpc("destruction_list"),
  ]);
  const candidates = (cand ?? []) as Candidate[];
  const requests = (reqs ?? []) as Req[];
  return (
    <div className="space-y-6">
      <section className="card">
        <h2 className="border-b border-slate-200 px-5 py-3 font-semibold">Arsip yang melewati masa retensi</h2>
        {candidates.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-500">Belum ada arsip yang boleh dimusnahkan.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {candidates.map((c) => (
              <li key={c.id} className="space-y-2 px-5 py-4">
                <p className="font-medium">
                  {c.number} · {c.title}
                </p>
                <p className="text-xs text-slate-500">Boleh dimusnahkan sejak {c.destroy_eligible_at}</p>
                <DestructionRequest meetingId={c.id} />
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="card">
        <h2 className="border-b border-slate-200 px-5 py-3 font-semibold">Usulan pemusnahan</h2>
        {requests.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-500">Belum ada usulan.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {requests.map((r) => (
              <li key={r.id} className="space-y-2 px-5 py-4">
                <div className="flex flex-wrap justify-between gap-2">
                  <p className="font-medium">
                    {r.meeting_number} · {r.meeting_title}
                  </p>
                  <span className="text-xs text-slate-600">{STATUS_LABEL[r.status] ?? r.status}</span>
                </div>
                <p className="text-sm text-slate-600">
                  Alasan: {r.reason} · diusulkan {r.requested_by_name} {fmtDateTime(r.requested_at)}
                </p>
                {r.decided_at && (
                  <p className="text-xs text-slate-500">
                    Diputuskan {r.decided_by_name} {fmtDateTime(r.decided_at)}
                    {r.decision_note && ` · ${r.decision_note}`}
                  </p>
                )}
                {r.can_decide && <DestructionDecision id={r.id} />}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
