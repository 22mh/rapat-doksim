"use client";

import Link from "next/link";
import { useActionState } from "react";
import { FormMessage } from "@/components/form-message";
import { decideMinutes } from "./actions";

export function DecisionForm({ meetingId }: { meetingId: string }) {
  const [state, action, pending] = useActionState(decideMinutes, null);
  if (state?.ok) {
    return (
      <section className="card space-y-3 p-5">
        <FormMessage state={state} />
        <div className="flex flex-wrap gap-2">
          <Link href={`/rapat/${meetingId}/notulen/final`} className="btn-primary">
            Lihat notulen final
          </Link>
          <Link href="/persetujuan" className="btn-secondary">
            Kembali ke daftar
          </Link>
        </div>
      </section>
    );
  }
  return (
    <section className="card space-y-3 p-5">
      <h2 className="font-semibold">Keputusan Pimpinan Rapat</h2>
      <form action={action} className="space-y-3">
        <input type="hidden" name="meeting_id" value={meetingId} />
        <div>
          <label htmlFor="decision-note" className="label">
            Catatan (wajib bila dikembalikan)
          </label>
          <textarea id="decision-note" name="note" rows={3} maxLength={1000} className="input" />
        </div>
        <p className="text-xs text-slate-500">
          Dengan mengesahkan, Anda menandatangani notulen ini secara elektronik. Isi notulen dibekukan dan hash dokumen
          dicatat agar keasliannya dapat diperiksa.
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="submit" name="decision" value="sahkan" className="btn-primary" disabled={pending}>
            {pending ? "Memproses…" : "Sahkan notulen"}
          </button>
          <button type="submit" name="decision" value="kembalikan" className="btn-secondary" disabled={pending}>
            Kembalikan untuk diperbaiki
          </button>
        </div>
      </form>
      <FormMessage state={state} />
    </section>
  );
}
