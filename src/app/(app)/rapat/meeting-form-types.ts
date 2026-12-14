import type { MeetingType, ParticipantRole, SecurityClass } from "@/lib/meetings";

export type InternalParticipant = {
  id: string;
  full_name: string;
  unit_name: string | null;
  role: ParticipantRole;
};

export type ExternalParticipant = {
  id?: string;
  key: string;
  name: string;
  org: string;
  position: string;
  email: string;
  phone: string;
  role: "peserta" | "narasumber";
};

export type MeetingFormValues = {
  unit_id: string;
  title: string;
  type: MeetingType;
  security_class: SecurityClass;
  date: string;
  start_time: string;
  end_time: string;
  location: string;
  online_link: string;
  description: string;
  agenda: { title: string; presenter: string; duration_min: string }[];
  co_unit_ids: string[];
  internal: InternalParticipant[];
  external: ExternalParticipant[];
};
