import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionTable, type ActionRow } from "@/components/action-table";
import { getMeeting } from "@/lib/meeting-data";
import { fmtDate } from "@/lib/meetings";
import { createClient } from "@/lib/supabase/server";
import { ActionForm } from "./action-form";

export const metadata: Metadata = { title: "Tindak lanjut rapat" };

const PLAN_STATUSES = ["berlangsung", "notulensi", "menunggu_pengesahan", "final", "diarsipkan"];

export default function MeetingActionsPage({ params }: PageProps<"/rapat/[id]/tindak-lanjut">) {
  return (
    <Suspense fallback={<p className="text-sm text-slate-500">Memuat…</p>}>
      <MeetingActions params={params} />
    </Suspense>
  );
}

async function MeetingActions({ params }: { params: PageProps<"/rapat/[id]/tindak-lanjut">["params"] }) {
  const { id } = await params;
  const meeting = await getMeeting(id);
  if (!meeting) notFound();
  const supabase = await createClient();
  const [{ data }, { data: stateData }, { data: units }] = await Promise.all([
    supabase.rpc("action_list", { p_scope: "semua", p_status: null, p_meeting: id }),
    supabase.rpc("minutes_state", { p_meeting: id }),
    supabase.from("units").select("id, name").eq("is_active", true).order("name"),
  ]);
  const rows = (data ?? []) as ActionRow[];
  const canPlan = Boolean((stateData as { can_write?: boolean } | null)?.can_write) && PLAN_STATUSES.includes(meeting.status);

  const people = meeting.participants
    .filter((p) => p.user_id && p.profile)
    .map((p) => ({ id: p.user_id as string, label: p.profile!.full_name + (p.profile!.unit ? ` (${p.profile!.unit.name})` : "") }))
    .sort((a, b) => a.label.localeCompare(b.label));

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/rapat/${id}`} className="text-sm text-brand-700 hover:underline">
          ← {meeting.title}
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">Tindak lanjut</h1>
        <p className="text-sm text-slate-600">
          {meeting.number} · {fmtDate(meeting.start_at)}
        </p>
      </div>
      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <ActionTable rows={rows} showMeeting={false} />
        <aside>
          {canPlan ? (
            <ActionForm
              meetingId={id}
              agenda={meeting.agenda.map((a) => ({ id: a.id, label: `${a.seq}. ${a.title}` }))}
              people={people}
              units={(units ?? []).map((u) => ({ id: u.id, label: u.name }))}
            />
          ) : (
            <section className="card p-5 text-sm text-slate-600">
              Tindak lanjut disusun oleh notulis atau penyelenggara setelah rapat berlangsung.
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
