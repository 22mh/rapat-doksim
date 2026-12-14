"use client";

import { useActionState, useState } from "react";
import { FormMessage } from "@/components/form-message";
import { createLink, revokeLink, sendPersonalLinks } from "./actions";

type TokenView = {
  id: string;
  label: string;
  personal: boolean;
  expires: string;
  usage: string;
  revoked: boolean;
};

export function ExternalLinks({
  meetingId,
  canSendPersonal,
  tokens,
}: {
  meetingId: string;
  canSendPersonal: boolean;
  tokens: TokenView[];
}) {
  const [created, createAction, creating] = useActionState(createLink, null);
  const [sendState, sendAction, sending] = useActionState(sendPersonalLinks, null);
  const [revokeState, revokeAction] = useActionState(revokeLink, null);
  const [copied, setCopied] = useState(false);

  const downloadQr = () => {
    if (!created?.ok) return;
    const blob = new Blob([created.qrSvg], { type: "image/svg+xml" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "qr-absensi.svg";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <section className="card space-y-4 p-5">
      <div>
        <h2 className="font-semibold">Absensi peserta eksternal</h2>
        <p className="text-sm text-slate-600">
          Peserta eksternal mengisi daftar hadir lewat link atau QR tanpa akun. Link hanya membuka form absensi, tidak
          membuka dokumen rapat.
        </p>
      </div>

      <form action={createAction} className="space-y-2">
        <input type="hidden" name="meeting_id" value={meetingId} />
        <div>
          <label htmlFor="link-label" className="label">
            Nama link (opsional)
          </label>
          <input id="link-label" name="label" maxLength={100} placeholder="mis. QR ruang rapat" className="input" />
        </div>
        <div>
          <label htmlFor="link-max" className="label">
            Batas pemakaian (opsional)
          </label>
          <input id="link-max" name="max_uses" type="number" min={1} max={1000} className="input" />
        </div>
        <button type="submit" className="btn-primary w-full" disabled={creating}>
          {creating ? "Membuat…" : "Buat link + QR"}
        </button>
      </form>

      {created && !created.ok && <FormMessage state={created} />}
      {created?.ok && (
        <div className="space-y-2 rounded-md border border-brand-100 bg-brand-50 p-3">
          <p className="text-xs font-medium text-brand-900">
            Simpan atau tampilkan sekarang. Demi keamanan, link ini tidak dapat ditampilkan lagi; buat link baru bila
            perlu.
          </p>
          <div
            className="mx-auto w-48 bg-white p-2 [&>svg]:h-auto [&>svg]:w-full"
            role="img"
            aria-label="Kode QR absensi"
            // SVG dibuat server oleh pustaka qrcode dari URL aplikasi sendiri.
            dangerouslySetInnerHTML={{ __html: created.qrSvg }}
          />
          <input readOnly value={created.url} aria-label="Link absensi" className="input font-mono text-xs" />
          <div className="flex gap-2">
            <button
              type="button"
              className="btn-secondary flex-1"
              onClick={async () => {
                await navigator.clipboard.writeText(created.url);
                setCopied(true);
              }}
            >
              {copied ? "Tersalin" : "Salin link"}
            </button>
            <button type="button" className="btn-secondary flex-1" onClick={downloadQr}>
              Unduh QR
            </button>
          </div>
        </div>
      )}

      {canSendPersonal && (
        <form action={sendAction} className="space-y-2 border-t border-slate-100 pt-4">
          <input type="hidden" name="meeting_id" value={meetingId} />
          <p className="text-sm text-slate-600">
            Atau kirim link pribadi sekali pakai lewat email ke setiap peserta eksternal yang belum hadir.
          </p>
          <button type="submit" className="btn-secondary w-full" disabled={sending}>
            {sending ? "Mengirim…" : "Kirim link pribadi"}
          </button>
          <FormMessage state={sendState} />
        </form>
      )}

      {tokens.length > 0 && (
        <div className="border-t border-slate-100 pt-4">
          <h3 className="mb-2 text-sm font-medium">Link yang pernah dibuat</h3>
          <ul className="space-y-2 text-sm">
            {tokens.map((t) => (
              <li key={t.id} className="flex items-start justify-between gap-2">
                <span>
                  {t.label}
                  <span className="block text-xs text-slate-500">
                    {t.revoked ? "Dicabut" : `Berlaku s.d. ${t.expires} WIB`} · dipakai {t.usage}
                  </span>
                </span>
                {!t.revoked && (
                  <form action={revokeAction}>
                    <input type="hidden" name="meeting_id" value={meetingId} />
                    <input type="hidden" name="token_id" value={t.id} />
                    <button type="submit" className="text-xs text-red-700 hover:underline">
                      Cabut
                    </button>
                  </form>
                )}
              </li>
            ))}
          </ul>
          <FormMessage state={revokeState} />
        </div>
      )}
    </section>
  );
}
