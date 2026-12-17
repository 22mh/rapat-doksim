"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { FormMessage } from "@/components/form-message";
import { createClient } from "@/lib/supabase/client";
import { deleteAttachment, downloadUrl, grantPhotoExemption, requestPhotoExemption } from "./actions";

const BUCKET = "dokumen-rapat";
const KIND_LABEL = { materi: "Materi rapat", lampiran: "Lampiran notulen", foto: "Foto kegiatan" } as const;
const ACCEPT = {
  foto: "image/jpeg,image/png,image/webp",
  dokumen:
    "application/pdf,image/jpeg,image/png,image/webp,.docx,.xlsx,.pptx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.openxmlformats-officedocument.presentationml.presentation",
};
const EXT_MIME: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

type Kind = keyof typeof KIND_LABEL;

export function Uploader({ meetingId, kinds }: { meetingId: string; kinds: Kind[] }) {
  const router = useRouter();
  const [kind, setKind] = useState<Kind>(kinds.includes("foto") ? "foto" : kinds[0]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; message: string } | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const files = fd.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
    const caption = String(fd.get("caption") ?? "").trim();
    if (files.length === 0) {
      setMessage({ ok: false, message: "Pilih berkas terlebih dahulu." });
      return;
    }
    setBusy(true);
    setMessage(null);
    const supabase = createClient();
    let done = 0;
    const errors: string[] = [];
    for (const file of files) {
      const mime = file.type || EXT_MIME[file.name.split(".").pop()?.toLowerCase() ?? ""] || "";
      const prep = await supabase.functions.invoke("files", {
        body: { action: "prepare", meeting_id: meetingId, kind, file_name: file.name, mime, size: file.size, caption },
      });
      if (prep.error) {
        errors.push(`${file.name}: ${await errorMessage(prep.error)}`);
        continue;
      }
      const { id, path, token } = prep.data as { id: string; path: string; token: string };
      const up = await supabase.storage.from(BUCKET).uploadToSignedUrl(path, token, file, { contentType: mime });
      if (up.error) {
        errors.push(`${file.name}: gagal mengunggah`);
        continue;
      }
      const fin = await supabase.functions.invoke("files", { body: { action: "complete", id } });
      if (fin.error) {
        errors.push(`${file.name}: ${await errorMessage(fin.error)}`);
        continue;
      }
      done++;
    }
    setBusy(false);
    form.reset();
    setMessage(
      errors.length
        ? { ok: false, message: `${done} berkas terunggah. Gagal: ${errors.join("; ")}` }
        : { ok: true, message: `${done} berkas terunggah.` },
    );
    router.refresh();
  }

  return (
    <section className="card space-y-3 p-5">
      <h2 className="font-semibold">Unggah berkas</h2>
      <form onSubmit={onSubmit} className="space-y-3">
        <div>
          <label htmlFor="kind" className="label">
            Jenis
          </label>
          <select id="kind" value={kind} onChange={(e) => setKind(e.target.value as Kind)} className="input">
            {kinds.map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="files" className="label">
            Berkas
          </label>
          <input
            id="files"
            name="files"
            type="file"
            multiple
            accept={kind === "foto" ? ACCEPT.foto : ACCEPT.dokumen}
            className="block w-full text-sm"
          />
          <p className="mt-1 text-xs text-slate-500">
            {kind === "foto" ? "JPG, PNG, atau WebP, maks. 10 MB per foto." : "PDF, DOCX, XLSX, PPTX, atau gambar, maks. 20 MB."}
          </p>
        </div>
        <div>
          <label htmlFor="caption" className="label">
            Keterangan (opsional)
          </label>
          <input id="caption" name="caption" maxLength={300} className="input" />
        </div>
        <button type="submit" className="btn-primary w-full" disabled={busy}>
          {busy ? "Mengunggah…" : "Unggah"}
        </button>
      </form>
      <FormMessage state={message} />
    </section>
  );
}

async function errorMessage(error: unknown) {
  const ctx = (error as { context?: Response }).context;
  try {
    const body = ctx ? await ctx.json() : null;
    if (body?.error) return String(body.error);
  } catch {
    // abaikan
  }
  return "gagal diproses";
}

export function DownloadButton({ id }: { id: string }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      className="text-xs text-brand-700 hover:underline"
      onClick={async () => {
        setBusy(true);
        const res = await downloadUrl(id);
        setBusy(false);
        if (res.ok) window.location.assign(res.url);
        else setFailed(true);
      }}
    >
      {failed ? "Gagal, coba lagi" : busy ? "Menyiapkan…" : "Unduh"}
    </button>
  );
}

export function DeleteButton({ meetingId, id, name }: { meetingId: string; id: string; name: string }) {
  const [state, action, pending] = useActionState(deleteAttachment, null);
  return (
    <form
      action={action}
      className="inline"
      onSubmit={(e) => {
        if (!confirm(`Hapus berkas "${name}"? Penghapusan tercatat di audit log.`)) e.preventDefault();
      }}
    >
      <input type="hidden" name="meeting_id" value={meetingId} />
      <input type="hidden" name="id" value={id} />
      <button
        type="submit"
        disabled={pending}
        className="rounded border border-red-200 px-2 py-0.5 text-xs font-medium text-red-700 hover:bg-red-50"
      >
        {pending ? "Menghapus…" : "Hapus"}
      </button>
      {state && !state.ok && <span className="ml-2 text-xs text-red-700">{state.message}</span>}
    </form>
  );
}

export function ExemptionForms({ meetingId, canRequest, isAdmin }: { meetingId: string; canRequest: boolean; isAdmin: boolean }) {
  const [reqState, reqAction, requesting] = useActionState(requestPhotoExemption, null);
  const [grantState, grantAction, granting] = useActionState(grantPhotoExemption, null);
  return (
    <section className="card space-y-3 p-5">
      <h2 className="font-semibold">Pengecualian foto</h2>
      <p className="text-sm text-slate-600">
        Foto kegiatan wajib. Bila rapat tidak dapat didokumentasikan dengan foto, pengecualian harus diberikan Admin Pusat
        dengan alasan tercatat.
      </p>
      {isAdmin ? (
        <form action={grantAction} className="space-y-2">
          <input type="hidden" name="meeting_id" value={meetingId} />
          <label htmlFor="grant-reason" className="label">
            Alasan pengecualian
          </label>
          <textarea id="grant-reason" name="reason" required maxLength={500} rows={2} className="input" />
          <button type="submit" className="btn-secondary w-full" disabled={granting}>
            Beri pengecualian
          </button>
          <FormMessage state={grantState} />
        </form>
      ) : (
        canRequest && (
          <form action={reqAction} className="space-y-2">
            <input type="hidden" name="meeting_id" value={meetingId} />
            <label htmlFor="req-reason" className="label">
              Alasan
            </label>
            <textarea id="req-reason" name="reason" required maxLength={500} rows={2} className="input" />
            <button type="submit" className="btn-secondary w-full" disabled={requesting}>
              Minta pengecualian ke Admin Pusat
            </button>
            <FormMessage state={reqState} />
          </form>
        )
      )}
    </section>
  );
}
