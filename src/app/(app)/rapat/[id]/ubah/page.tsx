import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { canManageMeeting, getMeeting } from "@/lib/meeting-data";
import { toWibParts } from "@/lib/meetings";
import { createClient } from "@/lib/supabase/server";
import { MeetingWizard } from "../../meeting-wizard";

export const metadata: Metadata = { title: "Ubah rapat" };

export default function UbahRapatPage({ params }: PageProps<"/rapat/[id]/ubah">) {
  return (
    <>
      <PageHeader title="Ubah rapat" description="Perubahan waktu atau tempat setelah undangan terkirim akan diberitahukan ke peserta." />
      <Suspense fallback={<p className="text-sm text-slate-500">Memuat…</p>}>
        <EditMeeting params={params} />
      </Suspense>
    </>
  );
}

async function EditMeeting({ params }: { params: PageProps<"/rapat/[id]/ubah">["params"] }) {
  const { id } = await params;
  const [meeting, manage] = await Promise.all([getMeeting(id), canManageMeeting(id)]);
  if (!meeting) notFound();
  if (!manage || !["draf", "terjadwal", "ditunda"].includes(meeting.status)) {
    return <div className="card max-w-xl p-6 text-sm">Rapat ini tidak dapat diubah oleh Anda pada status saat ini.</div>;
  }

  const supabase = await createClient();
  const { data: units } = await supabase.from("units").select("id, name").eq("is_active", true).order("name");
  const start = toWibParts(meeting.start_at);
  const end = toWibParts(meeting.end_at);

  return (
    <MeetingWizard
      meetingId={id}
      organizerUnits={[]}
      lockedUnit={{ id: meeting.unit_id, name: meeting.unit?.name ?? "" }}
      allUnits={(units ?? []) as { id: string; name: string }[]}
      initial={{
        unit_id: meeting.unit_id,
        title: meeting.title,
        type: meeting.type,
        security_class: meeting.security_class,
        date: start.date,
        start_time: start.time,
        end_time: end.time,
        location: meeting.location,
        online_link: meeting.online_link ?? "",
        description: meeting.description ?? "",
        agenda: meeting.agenda
          .toSorted((a, b) => a.seq - b.seq)
          .map((a) => ({ title: a.title, presenter: a.presenter ?? "", duration_min: a.duration_min ? String(a.duration_min) : "" })),
        co_unit_ids: meeting.co_units.map((c) => c.unit?.id).filter((x): x is string => Boolean(x)),
        internal: meeting.participants
          .filter((p) => p.user_id && p.user_id !== meeting.organizer_id)
          .map((p) => ({
            id: p.user_id as string,
            full_name: p.profile?.full_name ?? "",
            unit_name: p.profile?.unit?.name ?? null,
            role: p.role,
          })),
        external: meeting.participants
          .filter((p) => !p.user_id)
          .map((p) => ({
            id: p.id,
            key: p.id,
            name: p.ext_name ?? "",
            org: p.ext_org ?? "",
            position: p.ext_position ?? "",
            email: p.ext_email ?? "",
            phone: p.ext_phone ?? "",
            role: p.role === "narasumber" ? "narasumber" : "peserta",
          })),
      }}
    />
  );
}
