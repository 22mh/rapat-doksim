import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getAttendanceState, getMeeting } from "@/lib/meeting-data";
import {
  ATTENDANCE_META,
  ATTENDANCE_METHOD_LABEL,
  CHAIR_RULE_LABEL,
  PARTICIPANT_ROLE_LABEL,
  fmtDate,
  fmtTime,
  type AttendanceMethod,
  type AttendanceStatus,
} from "@/lib/meetings";
import { createClient } from "@/lib/supabase/server";
import { CloseAttendanceForm, RecordForm, SelfAttendance } from "./attendance-forms";
import { ExternalLinks } from "./external-links";

export const metadata: Metadata = { title: "Absensi rapat" };

export default function AbsensiPage({ params }: PageProps<"/rapat/[id]/absensi">) {
  return (
    <Suspense fallback={<p className="text-sm text-slate-500">Memuat…</p>}>
      <Absensi params={params} />
    </Suspense>
  );
}

type AttendanceRow = {
  participant_id: string;
  status: AttendanceStatus;
  method: AttendanceMethod;
  checked_in_at: string | null;
  note: string | null;
};

type TokenRow = {
  id: string;
  participant_id: string | null;
  label: string | null;
  expires_at: string;
  max_uses: number | null;
  used_count: number;
  revoked_at: string | null;
  created_at: string;
};

async function Absensi({ params }: { params: PageProps<"/rapat/[id]/absensi">["params"] }) {
  const { id } = await params;
  const meeting = await getMeeting(id);
  if (!meeting) notFound();
  const state = await getAttendanceState(id);
  if (!state) notFound();

  const supabase = await createClient();
  const { data: rows } = await supabase
    .from("attendance")
    .select("participant_id, status, method, checked_in_at, note")
    .eq("meeting_id", id);
  const byParticipant = new Map(((rows ?? []) as AttendanceRow[]).map((r) => [r.participant_id, r]));

  let tokens: TokenRow[] = [];
  if (state.can_manage) {
    const { data } = await supabase
      .from("attendance_tokens")
      .select("id, participant_id, label, expires_at, max_uses, used_count, revoked_at, created_at")
      .eq("meeting_id", id)
      .order("created_at", { ascending: false });
    tokens = (data ?? []) as TokenRow[];
  }

  let candidates: { user_id: string; full_name: string; unit_name: string | null; rule: string }[] = [];
  const active = ["terjadwal", "berlangsung"].includes(meeting.status) && !state.closed;
  if (state.can_record && active) {
    const { data } = await supabase.rpc("chair_candidates", { p_meeting: id });
    candidates = data ?? [];
  }

  const counts = { hadir: 0, terlambat: 0, izin: 0, tidak_hadir: 0, belum: 0 };
  for (const p of meeting.participants) {
    const r = byParticipant.get(p.id);
    if (r) counts[r.status]++;
    else counts.belum++;
  }
  const chairName = meeting.participants.find((p) => p.user_id === meeting.chair_id)?.profile?.full_name;
  const externalWithEmail = meeting.participants.some((p) => !p.user_id && p.ext_email);

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/rapat/${id}`} className="text-sm text-brand-700 hover:underline">
          ← {meeting.title}
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">Absensi</h1>
        <p className="text-sm text-slate-600">
          {fmtDate(meeting.start_at)}, {fmtTime(meeting.start_at)}–{fmtTime(meeting.end_at)} WIB · {meeting.location}
        </p>
      </div>

      <section className="grid gap-3 sm:grid-cols-5">
        <Stat label="Hadir" value={counts.hadir} />
        <Stat label="Terlambat" value={counts.terlambat} />
        <Stat label="Izin" value={counts.izin} />
        <Stat label="Tidak hadir" value={counts.tidak_hadir} />
        <Stat label="Belum tercatat" value={counts.belum} />
      </section>

      {state.closed ? (
        <p className="card p-4 text-sm">
          Absensi ditutup {state.closed_at && `${fmtDate(state.closed_at)} ${fmtTime(state.closed_at)} WIB`}.
          {chairName && (
            <>
              {" "}Pimpinan Rapat: <span className="font-medium">{chairName}</span>
              {meeting.chair_rule && ` (${CHAIR_RULE_LABEL[meeting.chair_rule] ?? meeting.chair_rule})`}.
            </>
          )}
        </p>
      ) : (
        active && (
          <p className="text-sm text-slate-600">
            Jendela absensi: {fmtDate(state.opens_at)} {fmtTime(state.opens_at)} sampai {fmtDate(state.closes_at)}{" "}
            {fmtTime(state.closes_at)} WIB.{" "}
            {state.open ? <span className="font-medium text-emerald-700">Sedang dibuka.</span> : "Belum dibuka."}
          </p>
        )
      )}

      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <section className="card overflow-x-auto">
          <h2 className="px-5 pt-5 font-semibold">Daftar hadir ({meeting.participants.length})</h2>
          <table className="mt-3 w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-2">Nama</th>
                <th className="px-5 py-2">Peran</th>
                <th className="px-5 py-2">Kehadiran</th>
                {state.can_record && active && <th className="px-5 py-2">Catat</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {meeting.participants.map((p) => {
                const r = byParticipant.get(p.id);
                return (
                  <tr key={p.id} className="align-top">
                    <td className="px-5 py-2">
                      {p.profile?.full_name ?? p.ext_name}
                      {!p.user_id && (
                        <span className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-800">eksternal</span>
                      )}
                      <span className="block text-xs text-slate-500">
                        {p.user_id ? p.profile?.unit?.name : [p.ext_position, p.ext_org].filter(Boolean).join(", ")}
                      </span>
                    </td>
                    <td className="px-5 py-2">{PARTICIPANT_ROLE_LABEL[p.role]}</td>
                    <td className="px-5 py-2">
                      {r ? (
                        <>
                          <span className={`rounded-full px-2 py-0.5 text-xs ${ATTENDANCE_META[r.status].className}`}>
                            {ATTENDANCE_META[r.status].label}
                          </span>
                          <span className="mt-1 block text-xs text-slate-500">
                            {[r.checked_in_at && `${fmtTime(r.checked_in_at)} WIB`, ATTENDANCE_METHOD_LABEL[r.method]]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                          {r.note && <span className="block text-xs text-slate-500">{r.note}</span>}
                        </>
                      ) : (
                        <span className="text-xs text-slate-400">Belum tercatat</span>
                      )}
                    </td>
                    {state.can_record && active && (
                      <td className="px-5 py-2">
                        <RecordForm meetingId={id} participantId={p.id} current={r?.status ?? null} />
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        <aside className="space-y-6">
          {state.my_participant_id && active && (
            <SelfAttendance meetingId={id} open={state.open} myStatus={state.my_status} />
          )}

          {state.can_record && active && (
            <CloseAttendanceForm meetingId={id} started={state.started} candidates={candidates} />
          )}

          {state.can_manage && active && (
            <ExternalLinks
              meetingId={id}
              canSendPersonal={externalWithEmail}
              tokens={tokens.map((t) => ({
                id: t.id,
                label: t.label ?? (t.participant_id ? "Link pribadi" : "Link umum"),
                personal: t.participant_id !== null,
                expires: `${fmtDate(t.expires_at)} ${fmtTime(t.expires_at)}`,
                usage: t.max_uses ? `${t.used_count}/${t.max_uses}` : `${t.used_count}`,
                revoked: t.revoked_at !== null,
              }))}
            />
          )}
        </aside>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="card p-4">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
    </div>
  );
}
