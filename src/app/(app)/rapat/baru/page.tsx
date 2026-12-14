import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { createClient } from "@/lib/supabase/server";
import { MeetingWizard } from "../meeting-wizard";

export const metadata: Metadata = { title: "Buat rapat" };

export default function BuatRapatPage() {
  return (
    <>
      <PageHeader title="Buat rapat" description="Isi data rapat. Rapat disimpan sebagai draf sampai undangan dikirim." />
      <Suspense fallback={<p className="text-sm text-slate-500">Memuat…</p>}>
        <NewMeeting />
      </Suspense>
    </>
  );
}

async function NewMeeting() {
  const supabase = await createClient();
  const [mine, units] = await Promise.all([
    supabase.rpc("my_organizer_units"),
    supabase.from("units").select("id, name").eq("is_active", true).order("name"),
  ]);
  const organizerUnits = ((mine.data ?? []) as { id: string; name: string }[]).map((u) => ({ id: u.id, name: u.name }));
  if (organizerUnits.length === 0) {
    return (
      <div className="card max-w-xl p-6 text-sm text-slate-700">
        Anda belum memiliki peran Penyelenggara pada unit mana pun. Minta Admin Pusat menambahkan peran tersebut.
      </div>
    );
  }
  return (
    <MeetingWizard
      meetingId={null}
      organizerUnits={organizerUnits}
      allUnits={(units.data ?? []) as { id: string; name: string }[]}
      initial={{
        unit_id: organizerUnits.length === 1 ? organizerUnits[0].id : "",
        title: "",
        type: "rutin",
        security_class: "terbuka",
        date: "",
        start_time: "09:00",
        end_time: "10:00",
        location: "",
        online_link: "",
        description: "",
        agenda: [{ title: "", presenter: "", duration_min: "" }],
        co_unit_ids: [],
        internal: [],
        external: [],
      }}
    />
  );
}
