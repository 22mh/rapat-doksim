"use client";

import { useActionState, useState } from "react";
import { FormMessage } from "@/components/form-message";
import type { MeetingStatus } from "@/lib/meetings";
import { changeStatus, sendInvitations } from "../actions";

export function MeetingActions({
  meetingId,
  status,
  invited,
}: {
  meetingId: string;
  status: MeetingStatus;
  invited: boolean;
}) {
  const [sendState, sendAction, sending] = useActionState(sendInvitations, null);
  const [statusState, statusAction, changing] = useActionState(changeStatus, null);
  const [mode, setMode] = useState<"ditunda" | "dibatalkan" | null>(null);

  const canSend = status === "draf" || status === "terjadwal";
  const canPostpone = status === "terjadwal";
  const canResume = status === "ditunda";
  const canCancel = status === "draf" || status === "terjadwal" || status === "ditunda";

  if (!canSend && !canPostpone && !canResume && !canCancel) return null;

  return (
    <section className="card space-y-4 p-5">
      <h2 className="font-semibold">Tindakan</h2>
      {canSend && (
        <form action={sendAction} className="space-y-2">
          <input type="hidden" name="meeting_id" value={meetingId} />
          <input type="hidden" name="resend" value={String(invited)} />
          <button type="submit" disabled={sending} className="btn-primary w-full">
            {sending ? "Mengirim…" : invited ? "Kirim ulang undangan" : "Kirim undangan dan jadwalkan"}
          </button>
          <FormMessage state={sendState} />
        </form>
      )}

      {canResume && (
        <form action={statusAction}>
          <input type="hidden" name="meeting_id" value={meetingId} />
          <input type="hidden" name="status" value="terjadwal" />
          <button type="submit" disabled={changing} className="btn-secondary w-full">
            Jadwalkan kembali
          </button>
        </form>
      )}

      <div className="flex gap-2">
        {canPostpone && (
          <button type="button" className="btn-secondary flex-1" onClick={() => setMode("ditunda")}>
            Tunda
          </button>
        )}
        {canCancel && (
          <button type="button" className="btn-danger flex-1" onClick={() => setMode("dibatalkan")}>
            Batalkan
          </button>
        )}
      </div>

      {mode && (
        <form action={statusAction} className="space-y-2 rounded-md border border-slate-200 p-3">
          <input type="hidden" name="meeting_id" value={meetingId} />
          <input type="hidden" name="status" value={mode} />
          <label htmlFor="reason" className="label">
            Alasan {mode === "ditunda" ? "penundaan" : "pembatalan"}
          </label>
          <textarea id="reason" name="reason" required rows={3} className="input" />
          <div className="flex gap-2">
            <button type="submit" disabled={changing} className={mode === "dibatalkan" ? "btn-danger" : "btn-primary"}>
              {mode === "ditunda" ? "Tunda rapat" : "Batalkan rapat"}
            </button>
            <button type="button" className="btn-secondary" onClick={() => setMode(null)}>
              Kembali
            </button>
          </div>
          <p className="text-xs text-slate-500">Peserta yang sudah diundang akan diberi tahu.</p>
        </form>
      )}
      <FormMessage state={statusState} />
    </section>
  );
}
