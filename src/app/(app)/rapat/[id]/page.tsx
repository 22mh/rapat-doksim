import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SecurityBadge, StatusBadge } from "@/components/badges";
import { canManageMeeting, getMeeting } from "@/lib/meeting-data";
import {
  INVITATION_STATUS_LABEL,
  MEETING_TYPE_LABEL,
  PARTICIPANT_ROLE_LABEL,
  fmtDate,
  fmtTime,
} from "@/lib/meetings";
import { createClient } from "@/lib/supabase/server";
import { MeetingActions } from "./meeting-actions";

export const metadata: Metadata = { title: "Detail rapat" };

export default function DetailRapatPage({ params }: PageProps<"/rapat/[id]">) {
  return (
    <Suspense fallback={<p className="text-sm text-slate-500">Memuat…</p>}>
      <Detail params={params} />
    </Suspense>
  );
}

async function Detail({ params }: { params: PageProps<"/rapat/[id]">["params"] }) {
  const { id } = await params;
  const meeting = await getMeeting(id);
  if (!meeting) notFound();
  const manage = await canManageMeeting(id);

  const supabase = await createClient();
  const { data: invitations } = await supabase
    .from("invitations")
    .select("participant_id, status, send_count, last_sent_at")
    .eq("meeting_id", id);
  const invByParticipant = new Map((invitations ?? []).map((i) => [i.participant_id, i]));
  const invited = (invitations ?? []).some((i) => i.send_count > 0);
  const editable = ["draf", "terjadwal", "ditunda"].includes(meeting.status);
  const showAttendance = !["draf", "ditunda", "dibatalkan"].includes(meeting.status);
  const chairName = meeting.participants.find((p) => p.user_id === meeting.chair_id)?.profile?.full_name;

  const { data: completenessData } = await supabase.rpc("meeting_completeness", { p_meeting: id });
  const completeness = (completenessData ?? {}) as {
    foto?: boolean;
    foto_dikecualikan?: boolean;
    notulen?: string;
    notulen_final?: boolean;
  };
  const minutesLabel: Record<string, string> = {
    belum: "belum ditulis",
    draf: "draf",
    diajukan: "menunggu pengesahan",
    revisi: "perlu revisi",
    disahkan: "disahkan",
  };

  const checklist: { label: string; done: boolean; note?: string }[] = [
    { label: "Undangan terkirim", done: invited },
    { label: "Daftar hadir ditutup", done: meeting.attendance_closed_at !== null },
    {
      label: completeness.foto_dikecualikan ? "Foto kegiatan (dikecualikan)" : "Foto kegiatan",
      done: completeness.foto === true,
    },
    {
      label: `Notulen disahkan${completeness.notulen && !completeness.notulen_final ? ` (${minutesLabel[completeness.notulen] ?? completeness.notulen})` : ""}`,
      done: completeness.notulen_final === true,
    },
    { label: "Tindak lanjut tercatat", done: false, note: "modul tindak lanjut" },
    { label: "Berita acara", done: false, note: "modul tindak lanjut" },
  ];
  const doneCount = checklist.filter((c) => c.done).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-xs text-slate-500">{meeting.number}</p>
          <h1 className="mt-1 text-2xl font-semibold">{meeting.title}</h1>
          <div className="mt-2 flex flex-wrap gap-2">
            <StatusBadge status={meeting.status} />
            <SecurityBadge value={meeting.security_class} />
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
              {MEETING_TYPE_LABEL[meeting.type]}
            </span>
          </div>
          {meeting.status_reason && (
            <p className="mt-2 text-sm text-slate-700">
              <span className="font-medium">Alasan:</span> {meeting.status_reason}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {showAttendance && (
            <Link href={`/rapat/${id}/absensi`} className="btn-primary">
              Absensi
            </Link>
          )}
          {showAttendance && (
            <Link href={`/rapat/${id}/notulen`} className="btn-secondary">
              Notulen
            </Link>
          )}
          <Link href={`/rapat/${id}/berkas`} className="btn-secondary">
            Lampiran dan foto
          </Link>
          {showAttendance && (
            <Link href={`/rapat/${id}/tindak-lanjut`} className="btn-secondary">
              Tindak lanjut
            </Link>
          )}
          {(meeting.status === "final" || meeting.status === "diarsipkan") && (
            <Link href={`/rapat/${id}/notulen/final`} className="btn-secondary">
              Notulen final
            </Link>
          )}
          {manage && editable && (
            <Link href={`/rapat/${id}/ubah`} className="btn-secondary">
              Ubah rapat
            </Link>
          )}
          {manage && (
            <Link href={`/rapat/${id}/undangan`} className="btn-secondary">
              Undangan
            </Link>
          )}
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_20rem]">
        <div className="space-y-6">
          <section className="card p-5">
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              <Info label="Tanggal" value={fmtDate(meeting.start_at)} />
              <Info label="Waktu" value={`${fmtTime(meeting.start_at)}–${fmtTime(meeting.end_at)} WIB`} />
              <Info label="Lokasi" value={meeting.location} />
              <Info
                label="Tautan daring"
                value={
                  meeting.online_link ? (
                    <a href={meeting.online_link} className="text-brand-700 hover:underline" rel="noopener noreferrer" target="_blank">
                      {meeting.online_link}
                    </a>
                  ) : (
                    "–"
                  )
                }
              />
              <Info label="Unit penyelenggara" value={meeting.unit?.name} />
              <Info
                label="Unit bersama"
                value={meeting.co_units.map((c) => c.unit?.name).filter(Boolean).join(", ") || "–"}
              />
              <Info label="Dibuat oleh" value={meeting.organizer?.full_name} />
              <Info label="Pimpinan Rapat" value={chairName ?? "Ditetapkan saat absensi ditutup"} />
              <Info
                label="Notulis"
                value={meeting.participants.find((p) => p.user_id === meeting.notulis_id)?.profile?.full_name ?? "Belum ditetapkan"}
              />
            </dl>
            {meeting.description && <p className="mt-4 whitespace-pre-line text-sm text-slate-700">{meeting.description}</p>}
          </section>

          <section className="card p-5">
            <h2 className="mb-3 font-semibold">Agenda</h2>
            <ol className="space-y-2 text-sm">
              {meeting.agenda
                .toSorted((a, b) => a.seq - b.seq)
                .map((a) => (
                  <li key={a.id} className="flex gap-3">
                    <span className="w-6 text-slate-500">{a.seq}.</span>
                    <span>
                      {a.title}
                      {(a.presenter || a.duration_min) && (
                        <span className="block text-xs text-slate-500">
                          {[a.presenter, a.duration_min && `${a.duration_min} menit`].filter(Boolean).join(" · ")}
                        </span>
                      )}
                    </span>
                  </li>
                ))}
            </ol>
          </section>

          <section className="card overflow-x-auto">
            <h2 className="px-5 pt-5 font-semibold">Peserta ({meeting.participants.length})</h2>
            <table className="mt-3 w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-2">Nama</th>
                  <th className="px-5 py-2">Asal</th>
                  <th className="px-5 py-2">Peran</th>
                  {manage && <th className="px-5 py-2">Undangan</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {meeting.participants.map((p) => {
                  const inv = invByParticipant.get(p.id);
                  return (
                    <tr key={p.id}>
                      <td className="px-5 py-2">
                        {p.profile?.full_name ?? p.ext_name}
                        {!p.user_id && (
                          <span className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-800">eksternal</span>
                        )}
                      </td>
                      <td className="px-5 py-2 text-slate-600">
                        {p.user_id ? p.profile?.unit?.name : [p.ext_position, p.ext_org].filter(Boolean).join(", ")}
                      </td>
                      <td className="px-5 py-2">{PARTICIPANT_ROLE_LABEL[p.role]}</td>
                      {manage && (
                        <td className="px-5 py-2 text-slate-600">
                          {inv && inv.send_count > 0 ? INVITATION_STATUS_LABEL[inv.status] : "Belum dikirim"}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        </div>

        <aside className="space-y-6">
          <section className="card p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-semibold">Kelengkapan dokumentasi</h2>
              <span className="text-sm text-slate-500">
                {doneCount}/{checklist.length}
              </span>
            </div>
            <div className="mb-4 h-2 rounded-full bg-slate-100">
              <div
                className="h-2 rounded-full bg-brand-600"
                style={{ width: `${(doneCount / checklist.length) * 100}%` }}
              />
            </div>
            <ul className="space-y-2 text-sm">
              {checklist.map((c) => (
                <li key={c.label} className="flex items-start gap-2">
                  <span
                    aria-hidden
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] ${
                      c.done ? "bg-emerald-600 text-white" : "border border-slate-300"
                    }`}
                  >
                    {c.done ? "✓" : ""}
                  </span>
                  <span>
                    {c.label}
                    <span className="sr-only">{c.done ? " (lengkap)" : " (belum)"}</span>
                    {!c.done && c.note && <span className="block text-xs text-slate-400">Tersedia di {c.note}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {manage && <MeetingActions meetingId={id} status={meeting.status} invited={invited} />}
        </aside>
      </div>
    </div>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className="mt-0.5 font-medium">{value}</dd>
    </div>
  );
}
