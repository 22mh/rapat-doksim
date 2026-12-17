"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { updateProgress } from "@/app/(app)/tindak-lanjut/actions";
import { FormMessage } from "@/components/form-message";

export type ActionRow = {
  id: string;
  meeting_id: string;
  meeting_number: string;
  meeting_title: string;
  agenda_title: string | null;
  title: string;
  detail: string | null;
  assignee_name: string | null;
  assignee_unit_name: string | null;
  due_date: string;
  status: "terbuka" | "proses" | "selesai" | "dibatalkan";
  progress: number;
  last_note: string | null;
  completed_at: string | null;
  overdue: boolean;
  can_update: boolean;
  can_plan: boolean;
};

export const ACTION_STATUS_META: Record<ActionRow["status"], { label: string; className: string }> = {
  terbuka: { label: "Terbuka", className: "bg-blue-50 text-blue-700" },
  proses: { label: "Dalam proses", className: "bg-amber-50 text-amber-800" },
  selesai: { label: "Selesai", className: "bg-emerald-50 text-emerald-800" },
  dibatalkan: { label: "Dibatalkan", className: "bg-slate-100 text-slate-600" },
};

function fmtDay(d: string) {
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
}

function ProgressForm({ row }: { row: ActionRow }) {
  const [state, action, pending] = useActionState(updateProgress, null);
  const [status, setStatus] = useState<ActionRow["status"]>(row.status === "terbuka" ? "proses" : row.status);
  return (
    <form action={action} className="grid gap-2 rounded-md bg-slate-50 p-3 sm:grid-cols-[10rem_6rem_1fr_auto] sm:items-end">
      <input type="hidden" name="id" value={row.id} />
      <input type="hidden" name="meeting_id" value={row.meeting_id} />
      <div>
        <label className="label" htmlFor={`st-${row.id}`}>
          Status
        </label>
        <select
          id={`st-${row.id}`}
          name="status"
          className="input"
          value={status}
          onChange={(e) => setStatus(e.target.value as ActionRow["status"])}
        >
          <option value="terbuka">Terbuka</option>
          <option value="proses">Dalam proses</option>
          <option value="selesai">Selesai</option>
          {row.can_plan && <option value="dibatalkan">Dibatalkan</option>}
        </select>
      </div>
      <div>
        <label className="label" htmlFor={`pg-${row.id}`}>
          Progres %
        </label>
        <input
          id={`pg-${row.id}`}
          name="progress"
          type="number"
          min={0}
          max={100}
          step={5}
          defaultValue={row.progress}
          disabled={status === "selesai"}
          className="input"
        />
      </div>
      <div>
        <label className="label" htmlFor={`nt-${row.id}`}>
          Catatan {status === "selesai" || status === "dibatalkan" ? "(wajib)" : ""}
        </label>
        <input id={`nt-${row.id}`} name="note" maxLength={500} className="input" />
      </div>
      <button type="submit" className="btn-primary" disabled={pending}>
        Simpan
      </button>
      <div className="sm:col-span-4">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function ActionTable({ rows, showMeeting = true }: { rows: ActionRow[]; showMeeting?: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  if (rows.length === 0) {
    return <div className="card p-8 text-center text-sm text-slate-500">Tidak ada tindak lanjut.</div>;
  }
  return (
    <ul className="card divide-y divide-slate-100">
      {rows.map((r) => (
        <li key={r.id} className="space-y-2 px-5 py-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-medium">{r.title}</p>
              {r.detail && <p className="text-sm text-slate-600">{r.detail}</p>}
              <p className="mt-1 text-xs text-slate-500">
                {showMeeting && (
                  <>
                    <Link href={`/rapat/${r.meeting_id}`} className="text-brand-700 hover:underline">
                      {r.meeting_number}
                    </Link>
                    {" · "}
                  </>
                )}
                {r.agenda_title && `${r.agenda_title} · `}
                PJ: {[r.assignee_name, r.assignee_unit_name].filter(Boolean).join(" / ")}
              </p>
              {r.last_note && <p className="mt-1 text-xs text-slate-600">Catatan terakhir: {r.last_note}</p>}
            </div>
            <div className="text-right text-sm">
              <span className={`rounded-full px-2 py-0.5 text-xs ${ACTION_STATUS_META[r.status].className}`}>
                {ACTION_STATUS_META[r.status].label}
              </span>
              <p className={`mt-1 text-xs ${r.overdue ? "font-semibold text-red-700" : "text-slate-500"}`}>
                Tenggat {fmtDay(r.due_date)}
                {r.overdue && " · terlambat"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100" aria-label={`Progres ${r.progress}%`}>
              <div className="h-full rounded-full bg-brand-600" style={{ width: `${r.progress}%` }} />
            </div>
            <span className="w-10 text-right text-xs text-slate-600">{r.progress}%</span>
            {r.can_update && (r.status === "terbuka" || r.status === "proses" || r.can_plan) && (
              <button
                type="button"
                className="text-sm font-medium text-brand-700 hover:underline"
                onClick={() => setOpen(open === r.id ? null : r.id)}
              >
                {open === r.id ? "Tutup" : "Perbarui"}
              </button>
            )}
          </div>
          {open === r.id && <ProgressForm row={r} />}
        </li>
      ))}
    </ul>
  );
}
