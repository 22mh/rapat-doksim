import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminGate } from "@/components/admin-gate";
import { PageHeader } from "@/components/page-header";
import { fmtDateTime } from "@/lib/meetings";
import { createClient } from "@/lib/supabase/server";
import { AccessDecision, AccessRevoke } from "../archive-forms";

export const metadata: Metadata = { title: "Izin akses" };

type Row = {
  id: string;
  meeting_id: string | null;
  meeting_number: string | null;
  meeting_title: string | null;
  security_class: string | null;
  scope: string;
  status: string;
  reason: string;
  requester_name: string | null;
  requester_unit: string | null;
  created_at: string;
  decided_at: string | null;
  decision_note: string | null;
  valid_until: string | null;
};

const SCOPE_LABEL: Record<string, string> = {
  lihat_notulen: "Lihat notulen",
  lihat_lampiran: "Lihat lampiran",
  lihat_sensitif: "Lihat data sensitif",
  ekspor: "Ekspor",
};
const TABS = [
  { value: "diminta", label: "Menunggu" },
  { value: "disetujui", label: "Disetujui" },
  { value: "ditolak", label: "Ditolak" },
  { value: "dicabut", label: "Dicabut" },
];

export default function IzinPage({ searchParams }: PageProps<"/arsip/izin">) {
  return (
    <>
      <PageHeader
        title="Izin akses"
        description="Permintaan membuka notulen rahasia atau data sensitif. Hanya Admin Pusat dengan verifikasi dua langkah yang memutuskan."
      />
      <Suspense fallback={<p className="text-sm text-slate-500">Memuat…</p>}>
        <AdminGate>{() => <Requests searchParams={searchParams} />}</AdminGate>
      </Suspense>
    </>
  );
}

async function Requests({ searchParams }: { searchParams: PageProps<"/arsip/izin">["searchParams"] }) {
  const params = await searchParams;
  const status = TABS.some((t) => t.value === params.status) ? String(params.status) : "diminta";
  const supabase = await createClient();
  const { data } = await supabase.rpc("access_requests", { p_status: status });
  const rows = (data ?? []) as Row[];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1 text-sm">
        {TABS.map((t) => (
          <Link
            key={t.value}
            href={`/arsip/izin?status=${t.value}`}
            className={`rounded-full border px-3 py-1 ${status === t.value ? "border-brand-600 bg-brand-50 text-brand-700" : "border-slate-300 text-slate-600"}`}
          >
            {t.label}
          </Link>
        ))}
      </div>
      {rows.length === 0 ? (
        <div className="card p-8 text-center text-sm text-slate-500">Tidak ada permintaan.</div>
      ) : (
        <ul className="card divide-y divide-slate-100">
          {rows.map((r) => (
            <li key={r.id} className="space-y-2 px-5 py-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-medium">
                    {r.requester_name ?? "-"}
                    {r.requester_unit && <span className="font-normal text-slate-500"> · {r.requester_unit}</span>}
                  </p>
                  <p className="text-sm">
                    {SCOPE_LABEL[r.scope] ?? r.scope} ·{" "}
                    {r.meeting_id ? (
                      <Link href={`/rapat/${r.meeting_id}`} className="text-brand-700 hover:underline">
                        {r.meeting_number} {r.meeting_title}
                      </Link>
                    ) : (
                      "unit"
                    )}
                    {r.security_class === "rahasia" && <span className="ml-2 text-xs font-semibold text-red-600">RAHASIA</span>}
                  </p>
                  <p className="text-sm text-slate-600">Alasan: {r.reason}</p>
                </div>
                <p className="text-xs text-slate-500">{fmtDateTime(r.created_at)}</p>
              </div>
              {r.status === "diminta" && <AccessDecision id={r.id} />}
              {r.status !== "diminta" && (
                <p className="text-xs text-slate-500">
                  Diputuskan {r.decided_at && fmtDateTime(r.decided_at)}
                  {r.valid_until && ` · berlaku s.d. ${fmtDateTime(r.valid_until)}`}
                  {r.decision_note && ` · ${r.decision_note}`}
                </p>
              )}
              {r.status === "disetujui" && <AccessRevoke id={r.id} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
