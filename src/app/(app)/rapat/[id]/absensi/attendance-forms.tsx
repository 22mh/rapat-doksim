"use client";

import { useActionState, useState } from "react";
import { FormMessage } from "@/components/form-message";
import { ATTENDANCE_META, CHAIR_RULE_LABEL, type AttendanceStatus } from "@/lib/meetings";
import { checkIn, closeAttendance, recordAttendance, requestExcuse } from "./actions";

export function SelfAttendance({
  meetingId,
  open,
  myStatus,
}: {
  meetingId: string;
  open: boolean;
  myStatus: string | null;
}) {
  const [inState, inAction, checking] = useActionState(checkIn, null);
  const [exState, exAction, excusing] = useActionState(requestExcuse, null);
  const [showExcuse, setShowExcuse] = useState(false);
  const present = myStatus === "hadir" || myStatus === "terlambat";

  return (
    <section className="card space-y-3 p-5">
      <h2 className="font-semibold">Kehadiran saya</h2>
      {myStatus && (
        <p className="text-sm">
          Status:{" "}
          <span className={`rounded-full px-2 py-0.5 text-xs ${ATTENDANCE_META[myStatus as AttendanceStatus]?.className}`}>
            {ATTENDANCE_META[myStatus as AttendanceStatus]?.label ?? myStatus}
          </span>
        </p>
      )}
      {!present && (
        <form action={inAction}>
          <input type="hidden" name="meeting_id" value={meetingId} />
          <button type="submit" className="btn-primary w-full" disabled={!open || checking}>
            {checking ? "Mencatat…" : "Saya hadir"}
          </button>
          {!open && <p className="mt-1 text-xs text-slate-500">Tombol aktif saat jendela absensi dibuka.</p>}
        </form>
      )}
      <FormMessage state={inState} />
      {!present && (
        <>
          {!showExcuse ? (
            <button type="button" className="btn-secondary w-full" onClick={() => setShowExcuse(true)}>
              Ajukan izin
            </button>
          ) : (
            <form action={exAction} className="space-y-2">
              <input type="hidden" name="meeting_id" value={meetingId} />
              <label htmlFor="excuse-note" className="label">
                Alasan izin
              </label>
              <textarea id="excuse-note" name="note" required maxLength={500} rows={2} className="input" />
              <button type="submit" className="btn-secondary w-full" disabled={excusing}>
                Simpan izin
              </button>
            </form>
          )}
          <FormMessage state={exState} />
        </>
      )}
    </section>
  );
}

export function RecordForm({
  meetingId,
  participantId,
  current,
}: {
  meetingId: string;
  participantId: string;
  current: AttendanceStatus | null;
}) {
  const [state, action, pending] = useActionState(recordAttendance, null);
  const [status, setStatus] = useState<string>(current ?? "");

  return (
    <form action={action} className="flex min-w-56 flex-col gap-1">
      <input type="hidden" name="meeting_id" value={meetingId} />
      <input type="hidden" name="participant_id" value={participantId} />
      <div className="flex gap-1">
        <select
          name="status"
          aria-label="Status kehadiran"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="input py-1"
        >
          <option value="" disabled>
            Pilih…
          </option>
          {(Object.keys(ATTENDANCE_META) as AttendanceStatus[]).map((s) => (
            <option key={s} value={s}>
              {ATTENDANCE_META[s].label}
            </option>
          ))}
        </select>
        <button type="submit" disabled={pending || !status} className="btn-secondary px-3 py-1">
          Simpan
        </button>
      </div>
      {(status === "izin" || status === "tidak_hadir") && (
        <input
          name="note"
          aria-label="Keterangan"
          placeholder={status === "izin" ? "Alasan izin (wajib)" : "Keterangan (opsional)"}
          required={status === "izin"}
          maxLength={500}
          className="input py-1"
        />
      )}
      {state && !state.ok && <FormMessage state={state} />}
    </form>
  );
}

export function CloseAttendanceForm({
  meetingId,
  started,
  candidates,
}: {
  meetingId: string;
  started: boolean;
  candidates: { user_id: string; full_name: string; unit_name: string | null; rule: string }[];
}) {
  const [state, action, pending] = useActionState(closeAttendance, null);
  const needsChoice = candidates.length > 1;

  return (
    <section className="card space-y-3 p-5">
      <h2 className="font-semibold">Tutup absensi</h2>
      <p className="text-sm text-slate-600">
        Peserta yang belum tercatat akan ditandai tidak hadir, semua link absensi dicabut, dan rapat masuk tahap
        notulensi.
      </p>
      <form action={action} className="space-y-3">
        <input type="hidden" name="meeting_id" value={meetingId} />
        {candidates.length === 0 && (
          <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
            Belum ada peserta internal yang hadir untuk ditetapkan sebagai Pimpinan Rapat.
          </p>
        )}
        {candidates.length === 1 && (
          <p className="text-sm">
            Pimpinan Rapat: <span className="font-medium">{candidates[0].full_name}</span>
            <span className="block text-xs text-slate-500">
              Ditetapkan otomatis: {CHAIR_RULE_LABEL[candidates[0].rule]}.
            </span>
          </p>
        )}
        {needsChoice && (
          <fieldset className="space-y-1">
            <legend className="label">Pilih Pimpinan Rapat ({CHAIR_RULE_LABEL[candidates[0].rule]})</legend>
            {candidates.map((c) => (
              <label key={c.user_id} className="flex items-start gap-2 text-sm">
                <input type="radio" name="chair_id" value={c.user_id} required className="mt-1" />
                <span>
                  {c.full_name}
                  {c.unit_name && <span className="block text-xs text-slate-500">{c.unit_name}</span>}
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <button
          type="submit"
          className="btn-primary w-full"
          disabled={pending || !started || candidates.length === 0}
        >
          {pending ? "Menutup…" : "Tutup absensi"}
        </button>
        {!started && <p className="text-xs text-slate-500">Absensi dapat ditutup setelah rapat dimulai.</p>}
        <FormMessage state={state} />
      </form>
    </section>
  );
}
