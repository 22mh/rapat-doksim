import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { MeetingStatus, MeetingType, ParticipantRole, SecurityClass } from "@/lib/meetings";

export type MeetingDetail = {
  id: string;
  number: string;
  title: string;
  type: MeetingType;
  security_class: SecurityClass;
  status: MeetingStatus;
  status_reason: string | null;
  unit_id: string;
  organizer_id: string;
  notulis_id: string | null;
  chair_id: string | null;
  start_at: string;
  end_at: string;
  location: string;
  online_link: string | null;
  description: string | null;
  created_at: string;
  held_at: string | null;
  attendance_closed_at: string | null;
  chair_rule: string | null;
  unit: { name: string; code: string } | null;
  organizer: { full_name: string } | null;
  agenda: { id: string; seq: number; title: string; presenter: string | null; duration_min: number | null }[];
  co_units: { unit: { id: string; name: string } | null }[];
  participants: {
    id: string;
    user_id: string | null;
    role: ParticipantRole;
    ext_name: string | null;
    ext_org: string | null;
    ext_position: string | null;
    ext_email: string | null;
    ext_phone: string | null;
    profile: { full_name: string; jabatan: string | null; email: string; phone: string | null; unit: { name: string } | null } | null;
  }[];
};

/** Satu rapat beserta agenda, unit bersama, dan peserta. Null bila tidak ada atau tidak berhak (RLS). */
export async function getMeeting(id: string): Promise<MeetingDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("meetings")
    .select(
      `id, number, title, type, security_class, status, status_reason, unit_id, organizer_id, notulis_id, chair_id,
       start_at, end_at, location, online_link, description, created_at, held_at, attendance_closed_at, chair_rule,
       unit:units!meetings_unit_id_fkey(name, code),
       organizer:profiles!meetings_organizer_id_fkey(full_name),
       agenda:meeting_agenda_items(id, seq, title, presenter, duration_min),
       co_units:meeting_units(unit:units(id, name)),
       participants:meeting_participants(id, user_id, role, ext_name, ext_org, ext_position, ext_email, ext_phone,
         profile:profiles(full_name, jabatan, email, phone, unit:units(name)))`,
    )
    .eq("id", id)
    .order("seq", { referencedTable: "meeting_agenda_items" })
    .maybeSingle();
  return (data as unknown as MeetingDetail) ?? null;
}

export type AttendanceState = {
  open: boolean;
  closed: boolean;
  closed_at: string | null;
  opens_at: string;
  closes_at: string;
  started: boolean;
  can_record: boolean;
  can_manage: boolean;
  my_participant_id: string | null;
  my_status: string | null;
};

export async function getAttendanceState(id: string): Promise<AttendanceState | null> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("attendance_state", { p_meeting: id });
  return (data as AttendanceState | null) ?? null;
}

export async function canManageMeeting(id: string) {
  const supabase = await createClient();
  const { data } = await supabase.rpc("can_manage_meeting", { p_id: id });
  return data === true;
}
