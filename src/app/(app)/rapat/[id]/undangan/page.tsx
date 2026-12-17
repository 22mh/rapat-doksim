import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { canManageMeeting, getMeeting } from "@/lib/meeting-data";
import { INVITATION_STATUS_LABEL, PARTICIPANT_ROLE_LABEL, fmtDate, fmtDateTime, fmtTime } from "@/lib/meetings";
import { createClient } from "@/lib/supabase/server";
import { MeetingActions } from "../meeting-actions";
import { WaSendButton, WaShareAll } from "./wa-share";

export const metadata: Metadata = { title: "Undangan rapat" };

export default function UndanganPage({ params }: PageProps<"/rapat/[id]/undangan">) {
  return (
    <Suspense fallback={<p className="text-sm text-slate-500">Memuat…</p>}>
      <Invitations params={params} />
    </Suspense>
  );
}

async function Invitations({ params }: { params: PageProps<"/rapat/[id]/undangan">["params"] }) {
  const { id } = await params;
  const [meeting, manage] = await Promise.all([getMeeting(id), canManageMeeting(id)]);
  if (!meeting) notFound();
  if (!manage) {
    return <div className="card max-w-xl p-6 text-sm">Halaman undangan hanya untuk penyelenggara rapat.</div>;
  }

  const supabase = await createClient();
  const { data: invitations } = await supabase
    .from("invitations")
    .select("participant_id, status, send_count, last_sent_at, last_error")
    .eq("meeting_id", id);
  const inv = new Map((invitations ?? []).map((i) => [i.participant_id, i]));
  const invited = (invitations ?? []).some((i) => i.send_count > 0);
  const agenda = meeting.agenda.toSorted((a, b) => a.seq - b.seq);
  const waText = [
    `*Undangan rapat: ${meeting.title}*`,
    "",
    "Dengan hormat, Bapak/Ibu diundang menghadiri rapat dengan rincian berikut:",
    `Nomor: ${meeting.number}`,
    `Hari/tanggal: ${fmtDate(meeting.start_at)}`,
    `Waktu: ${fmtTime(meeting.start_at)}–${fmtTime(meeting.end_at)} WIB`,
    `Tempat: ${meeting.location}`,
    ...(meeting.online_link ? [`Tautan daring: ${meeting.online_link}`] : []),
    "",
    "Agenda:",
    ...agenda.map((a, i) => `${i + 1}. ${a.title}`),
    ...(meeting.description ? ["", meeting.description] : []),
    "",
    `${meeting.unit?.name ?? ""}`.trim(),
  ]
    .join("\n")
    .trim();
  const meetingPath = `/rapat/${id}`;

  return (
    <>
      <PageHeader
        title="Undangan rapat"
        description={`${meeting.number} · ${meeting.title}`}
        actions={
          <Link href={`/rapat/${id}`} className="btn-secondary">
            Kembali ke rapat
          </Link>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[1fr_20rem]">
        <div className="space-y-6">
          <section className="card p-6">
            <h2 className="mb-4 font-semibold">Pratinjau isi undangan</h2>
            <div className="rounded-md border border-slate-200 bg-slate-50 p-5 text-sm leading-relaxed">
              <p className="font-semibold">Undangan rapat: {meeting.title}</p>
              <p className="mt-3">Dengan hormat, Bapak/Ibu diundang menghadiri rapat dengan rincian berikut:</p>
              <table className="mt-3">
                <tbody>
                  <PreviewRow label="Nomor" value={meeting.number} />
                  <PreviewRow label="Hari/tanggal" value={fmtDate(meeting.start_at)} />
                  <PreviewRow label="Waktu" value={`${fmtTime(meeting.start_at)}–${fmtTime(meeting.end_at)} WIB`} />
                  <PreviewRow label="Tempat" value={meeting.location} />
                  {meeting.online_link && <PreviewRow label="Tautan daring" value={meeting.online_link} />}
                </tbody>
              </table>
              <p className="mt-3 font-medium">Agenda:</p>
              <ol className="list-decimal pl-5">
                {agenda.map((a) => (
                  <li key={a.id}>{a.title}</li>
                ))}
              </ol>
              {meeting.description && <p className="mt-3 whitespace-pre-line">{meeting.description}</p>}
            </div>
            <p className="mt-3 text-xs text-slate-500">
              Peserta internal menerima notifikasi di aplikasi dan email. Peserta eksternal hanya menerima email tanpa tautan ke aplikasi.
              Tautan absensi eksternal tersedia pada modul absensi. Surat undangan PDF tersedia pada modul ekspor.
            </p>
          </section>

          <section className="card overflow-x-auto">
            <h2 className="px-5 pt-5 font-semibold">Penerima</h2>
            <table className="mt-3 w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-2">Nama</th>
                  <th className="px-5 py-2">Email</th>
                  <th className="px-5 py-2">Peran</th>
                  <th className="px-5 py-2">Status</th>
                  <th className="px-5 py-2">Terakhir dikirim</th>
                  <th className="px-5 py-2">WhatsApp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {meeting.participants.map((p) => {
                  const i = inv.get(p.id);
                  const email = p.user_id ? p.profile?.email : p.ext_email;
                  return (
                    <tr key={p.id}>
                      <td className="px-5 py-2">{p.profile?.full_name ?? p.ext_name}</td>
                      <td className="px-5 py-2 text-slate-600">{email ?? <span className="text-amber-700">tanpa email</span>}</td>
                      <td className="px-5 py-2">{PARTICIPANT_ROLE_LABEL[p.role]}</td>
                      <td className="px-5 py-2">
                        {i && i.send_count > 0 ? INVITATION_STATUS_LABEL[i.status] : "Belum dikirim"}
                        {i?.last_error && <span className="block text-xs text-red-700">{i.last_error}</span>}
                      </td>
                      <td className="px-5 py-2 text-slate-600">{i?.last_sent_at ? fmtDateTime(i.last_sent_at) : "–"}</td>
                      <td className="px-5 py-2">
                        <WaSendButton
                          text={waText}
                          name={p.profile?.full_name ?? p.ext_name ?? ""}
                          phone={p.user_id ? (p.profile?.phone ?? null) : p.ext_phone}
                          internal={Boolean(p.user_id)}
                          meetingPath={meetingPath}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        </div>
        <aside className="space-y-6">
          <MeetingActions meetingId={id} status={meeting.status} invited={invited} />
          <section className="card space-y-3 p-5">
            <h2 className="font-semibold">WhatsApp</h2>
            <p className="text-sm text-slate-600">
              Kirim undangan lewat WhatsApp Anda sendiri. Pilih &quot;Kirim WA&quot; per peserta pada tabel penerima, atau
              bagikan sekaligus ke grup. Peserta eksternal tidak diberi tautan aplikasi.
            </p>
            <WaShareAll text={waText} meetingPath={meetingPath} />
          </section>
        </aside>
      </div>
    </>
  );
}

function PreviewRow({ label, value }: { label: string; value: string }) {
  return (
    <tr>
      <td className="pr-4 align-top text-slate-600">{label}</td>
      <td className="pr-2 align-top">:</td>
      <td>{value}</td>
    </tr>
  );
}
