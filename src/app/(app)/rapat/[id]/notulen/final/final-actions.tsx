"use client";

import { useActionState, useState } from "react";
import { FormMessage } from "@/components/form-message";
import { archiveMeeting, logPrint } from "./actions";

export function PrintButton({ meetingId }: { meetingId: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="btn-primary"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await logPrint(meetingId);
        setBusy(false);
        window.print();
      }}
    >
      Cetak / simpan PDF
    </button>
  );
}

export function ArchiveButton({ meetingId }: { meetingId: string }) {
  const [state, action, pending] = useActionState(archiveMeeting, null);
  if (state?.ok) return <FormMessage state={state} />;
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="meeting_id" value={meetingId} />
      <button type="submit" className="btn-secondary" disabled={pending}>
        Arsipkan rapat
      </button>
      <FormMessage state={state} />
    </form>
  );
}
