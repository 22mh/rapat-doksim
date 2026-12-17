"use client";

import { useActionState } from "react";
import { FormMessage } from "@/components/form-message";
import { decideAccess, decideDestruction, requestDestruction, revokeAccess } from "./actions";

export function AccessDecision({ id }: { id: string }) {
  const [state, action, pending] = useActionState(decideAccess, null);
  if (state?.ok) return <FormMessage state={state} />;
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="id" value={id} />
      <div>
        <label className="label" htmlFor={`d-${id}`}>
          Berlaku (hari)
        </label>
        <input id={`d-${id}`} name="days" type="number" min={1} max={365} defaultValue={30} className="input w-24" />
      </div>
      <div className="min-w-48 flex-1">
        <label className="label" htmlFor={`n-${id}`}>
          Catatan (wajib bila ditolak)
        </label>
        <input id={`n-${id}`} name="note" maxLength={500} className="input" />
      </div>
      <button type="submit" name="decision" value="setuju" className="btn-primary" disabled={pending}>
        Setujui
      </button>
      <button type="submit" name="decision" value="tolak" className="btn-secondary" disabled={pending}>
        Tolak
      </button>
      <div className="w-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function AccessRevoke({ id }: { id: string }) {
  const [state, action, pending] = useActionState(revokeAccess, null);
  if (state?.ok) return <FormMessage state={state} />;
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="text-sm font-medium text-red-700 hover:underline" disabled={pending}>
        Cabut
      </button>
      <FormMessage state={state} />
    </form>
  );
}

export function DestructionRequest({ meetingId }: { meetingId: string }) {
  const [state, action, pending] = useActionState(requestDestruction, null);
  if (state?.ok) return <FormMessage state={state} />;
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="meeting_id" value={meetingId} />
      <input name="reason" required maxLength={500} placeholder="Alasan pemusnahan" className="input min-w-48 flex-1" />
      <button type="submit" className="btn-danger" disabled={pending}>
        Usulkan pemusnahan
      </button>
      <div className="w-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function DestructionDecision({ id }: { id: string }) {
  const [state, action, pending] = useActionState(decideDestruction, null);
  if (state?.ok) return <FormMessage state={state} />;
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="id" value={id} />
      <input name="note" maxLength={500} placeholder="Catatan (wajib bila ditolak)" className="input min-w-48 flex-1" />
      <button type="submit" name="decision" value="setuju" className="btn-danger" disabled={pending}>
        Setujui pemusnahan
      </button>
      <button type="submit" name="decision" value="tolak" className="btn-secondary" disabled={pending}>
        Tolak
      </button>
      <div className="w-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}
