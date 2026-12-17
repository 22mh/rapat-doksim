"use client";

import { useActionState, useEffect, useRef } from "react";
import { saveActionItem } from "@/app/(app)/tindak-lanjut/actions";
import { FormMessage } from "@/components/form-message";

type Option = { id: string; label: string };

export function ActionForm({
  meetingId,
  agenda,
  people,
  units,
}: {
  meetingId: string;
  agenda: Option[];
  people: Option[];
  units: Option[];
}) {
  const [state, action, pending] = useActionState(saveActionItem, null);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) formRef.current?.reset();
  }, [state]);

  return (
    <section className="card space-y-3 p-5">
      <h2 className="font-semibold">Tambah tindak lanjut</h2>
      <form ref={formRef} action={action} className="space-y-3">
        <input type="hidden" name="meeting_id" value={meetingId} />
        <div>
          <label htmlFor="tl-title" className="label">
            Uraian
          </label>
          <input id="tl-title" name="title" required maxLength={300} className="input" />
        </div>
        <div>
          <label htmlFor="tl-detail" className="label">
            Rincian (opsional)
          </label>
          <textarea id="tl-detail" name="detail" rows={2} maxLength={4000} className="input" />
        </div>
        <div>
          <label htmlFor="tl-agenda" className="label">
            Agenda terkait
          </label>
          <select id="tl-agenda" name="agenda_item_id" className="input" defaultValue="">
            <option value="">Tidak spesifik</option>
            {agenda.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="tl-person" className="label">
            Penanggung jawab (pegawai)
          </label>
          <select id="tl-person" name="assignee_id" className="input" defaultValue="">
            <option value="">Tidak ada</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="tl-unit" className="label">
            dan/atau unit penanggung jawab
          </label>
          <select id="tl-unit" name="assignee_unit_id" className="input" defaultValue="">
            <option value="">Tidak ada</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="tl-due" className="label">
            Tenggat
          </label>
          <input id="tl-due" name="due_date" type="date" required className="input" />
        </div>
        <button type="submit" className="btn-primary w-full" disabled={pending}>
          {pending ? "Menyimpan…" : "Tambah"}
        </button>
      </form>
      <FormMessage state={state} />
    </section>
  );
}
