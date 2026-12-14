"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { FormMessage } from "@/components/form-message";
import { requestMinutesAccess, saveMinutes, submitMinutes, withdrawMinutes } from "./actions";
import type { MinutesContent, MinutesState } from "./types";

const AUTOSAVE_MS = 2000;

type SaveStatus = { kind: "idle" | "saving" | "saved" | "error"; message?: string; at?: string };

export function MinutesEditor({
  meetingId,
  initial,
  updatedAt,
  editable,
}: {
  meetingId: string;
  initial: MinutesContent;
  updatedAt: string | null;
  editable: boolean;
}) {
  const [content, setContent] = useState<MinutesContent>(initial);
  const [dirty, setDirty] = useState(false);
  const [save, setSave] = useState<SaveStatus>({ kind: "idle" });
  const [conflict, setConflict] = useState(false);
  // Dinaikkan bila ada ketikan baru selama penyimpanan berjalan, agar disimpan ulang.
  const [retry, setRetry] = useState(0);
  const base = useRef<string | null>(updatedAt);
  const saving = useRef(false);
  const latest = useRef(content);

  useEffect(() => {
    latest.current = content;
  }, [content]);

  useEffect(() => {
    if (!dirty || !editable || conflict) return;
    const timer = setTimeout(async () => {
      if (saving.current) return;
      saving.current = true;
      setSave({ kind: "saving" });
      const snapshot = latest.current;
      const res = await saveMinutes(meetingId, snapshot, base.current);
      saving.current = false;
      if (res.ok) {
        base.current = res.updatedAt;
        if (latest.current === snapshot) setDirty(false);
        else setRetry((n) => n + 1);
        setSave({
          kind: "saved",
          at: new Date(res.updatedAt).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }),
        });
      } else {
        setConflict(res.conflict);
        setSave({ kind: "error", message: res.message });
      }
    }, AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [content, dirty, editable, conflict, meetingId, retry]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const update = (patch: Partial<MinutesContent>) => {
    setContent((c) => ({ ...c, ...patch }));
    setDirty(true);
  };
  const updateAgenda = (index: number, field: "pembahasan" | "keputusan", value: string) => {
    setContent((c) => ({
      ...c,
      agenda: c.agenda.map((a, i) => (i === index ? { ...a, [field]: value } : a)),
    }));
    setDirty(true);
  };

  return (
    <section className="card space-y-6 p-5">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Isi notulen</h2>
        {editable && (
          <span aria-live="polite" className="text-xs text-slate-500">
            {save.kind === "saving" && "Menyimpan…"}
            {save.kind === "saved" && !dirty && `Tersimpan ${save.at}`}
            {save.kind !== "saving" && dirty && !conflict && "Perubahan belum tersimpan"}
          </span>
        )}
      </div>

      {save.kind === "error" && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {save.message}
        </p>
      )}

      <Field
        id="pembukaan"
        label="Pembukaan"
        hint="Waktu dibuka, pemimpin rapat, pengantar."
        value={content.pembukaan}
        editable={editable}
        onChange={(v) => update({ pembukaan: v })}
      />

      {content.agenda.map((a, i) => (
        <fieldset key={a.agenda_item_id} className="space-y-3 rounded-md border border-slate-200 p-4">
          <legend className="px-1 text-sm font-semibold">
            Agenda {i + 1}: {a.title}
          </legend>
          <Field
            id={`pembahasan-${i}`}
            label="Pembahasan"
            value={a.pembahasan}
            editable={editable}
            rows={6}
            onChange={(v) => updateAgenda(i, "pembahasan", v)}
          />
          <Field
            id={`keputusan-${i}`}
            label="Keputusan / kesimpulan"
            value={a.keputusan}
            editable={editable}
            onChange={(v) => updateAgenda(i, "keputusan", v)}
          />
        </fieldset>
      ))}

      <Field
        id="lain_lain"
        label="Lain-lain"
        value={content.lain_lain}
        editable={editable}
        onChange={(v) => update({ lain_lain: v })}
      />
      <Field
        id="penutup"
        label="Penutup"
        hint="Waktu ditutup dan catatan penutup."
        value={content.penutup}
        editable={editable}
        onChange={(v) => update({ penutup: v })}
      />
    </section>
  );
}

function Field({
  id,
  label,
  hint,
  value,
  editable,
  rows = 3,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  editable: boolean;
  rows?: number;
  onChange: (v: string) => void;
}) {
  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
      </label>
      {hint && editable && <p className="mb-1 text-xs text-slate-500">{hint}</p>}
      {editable ? (
        <textarea id={id} value={value} rows={rows} onChange={(e) => onChange(e.target.value)} className="input" />
      ) : (
        <p id={id} className="whitespace-pre-line text-sm text-slate-800">
          {value || <span className="text-slate-400">–</span>}
        </p>
      )}
    </div>
  );
}

export function SubmitPanel({
  meetingId,
  status,
  meetingStatus,
  missing,
}: {
  meetingId: string;
  status: MinutesState["status"];
  meetingStatus: string;
  missing: string[];
}) {
  const [submitState, submitAction, submitting] = useActionState(submitMinutes, null);
  const [withdrawState, withdrawAction, withdrawing] = useActionState(withdrawMinutes, null);

  if (status === "diajukan") {
    return (
      <section className="card space-y-3 p-5">
        <h2 className="font-semibold">Menunggu pengesahan</h2>
        <p className="text-sm text-slate-600">Notulen sedang menunggu keputusan Pimpinan Rapat.</p>
        <form action={withdrawAction}>
          <input type="hidden" name="meeting_id" value={meetingId} />
          <button type="submit" className="btn-secondary w-full" disabled={withdrawing}>
            Tarik kembali untuk diperbaiki
          </button>
        </form>
        <FormMessage state={withdrawState} />
      </section>
    );
  }
  if (status !== "draf" && status !== "revisi") return null;

  return (
    <section className="card space-y-3 p-5">
      <h2 className="font-semibold">Ajukan pengesahan</h2>
      {missing.length > 0 ? (
        <ul className="list-disc space-y-1 pl-5 text-sm text-amber-800">
          {missing.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-emerald-700">Semua syarat terpenuhi.</p>
      )}
      <form action={submitAction} className="space-y-2">
        <input type="hidden" name="meeting_id" value={meetingId} />
        <label htmlFor="submit-note" className="label">
          Catatan versi (opsional)
        </label>
        <input id="submit-note" name="note" maxLength={300} className="input" />
        <button
          type="submit"
          className="btn-primary w-full"
          disabled={submitting || missing.length > 0 || meetingStatus !== "notulensi"}
        >
          {submitting ? "Mengajukan…" : "Ajukan ke Pimpinan Rapat"}
        </button>
        <p className="text-xs text-slate-500">Muat ulang halaman setelah melengkapi syarat agar daftar ini diperbarui.</p>
      </form>
      <FormMessage state={submitState} />
    </section>
  );
}

export function AccessRequest({ meetingId, pending, rejected }: { meetingId: string; pending: boolean; rejected: boolean }) {
  const [state, action, sending] = useActionState(requestMinutesAccess, null);
  return (
    <section className="card max-w-xl space-y-3 p-5">
      <h2 className="font-semibold">Notulen rahasia</h2>
      <p className="text-sm text-slate-600">
        Notulen rapat ini hanya dapat dibaca inti rapat dan unit induk penyelenggara. Pengguna lain memerlukan izin Admin
        Pusat.
      </p>
      {pending ? (
        <p className="rounded-md bg-slate-50 px-3 py-2 text-sm">Permintaan akses Anda sedang menunggu keputusan Admin Pusat.</p>
      ) : (
        <form action={action} className="space-y-2">
          <input type="hidden" name="meeting_id" value={meetingId} />
          {rejected && <p className="text-sm text-red-700">Permintaan sebelumnya ditolak. Anda dapat mengajukan kembali.</p>}
          <label htmlFor="access-reason" className="label">
            Alasan memerlukan akses
          </label>
          <textarea id="access-reason" name="reason" required maxLength={500} rows={3} className="input" />
          <button type="submit" className="btn-primary" disabled={sending}>
            Minta akses
          </button>
        </form>
      )}
      <FormMessage state={state} />
    </section>
  );
}
