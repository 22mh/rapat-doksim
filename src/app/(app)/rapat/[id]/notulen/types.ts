export type MinutesAgenda = { agenda_item_id: string; title: string; pembahasan: string; keputusan: string };

export type MinutesContent = {
  pembukaan: string;
  agenda: MinutesAgenda[];
  lain_lain: string;
  penutup: string;
};

export type MinutesState = {
  can_view: boolean;
  can_write: boolean;
  editable: boolean;
  can_upload: boolean;
  meeting_status: string;
  status: "draf" | "diajukan" | "revisi" | "disahkan" | "dibatalkan";
  version: number;
  updated_at: string | null;
  return_note: string | null;
  photo_exempt: boolean;
  photo_exempt_reason: string | null;
  missing: string[];
  is_admin: boolean;
};

export const DOC_STATUS_META: Record<MinutesState["status"], { label: string; className: string }> = {
  draf: { label: "Draf", className: "bg-slate-100 text-slate-700" },
  diajukan: { label: "Diajukan", className: "bg-orange-50 text-orange-800" },
  revisi: { label: "Perlu revisi", className: "bg-amber-50 text-amber-800" },
  disahkan: { label: "Disahkan", className: "bg-emerald-50 text-emerald-800" },
  dibatalkan: { label: "Dibatalkan", className: "bg-red-50 text-red-700" },
};
