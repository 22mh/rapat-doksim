"use client";

import { useState } from "react";

/** Nomor Indonesia ke format wa.me (62…). Null bila tidak valid. */
export function normalizeWa(raw: string | null | undefined) {
  let d = (raw ?? "").replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  d = d.replace(/\D/g, "");
  if (d.startsWith("0")) d = `62${d.slice(1)}`;
  else if (d.startsWith("8")) d = `62${d}`;
  return /^\d{9,15}$/.test(d) ? d : null;
}

function waUrl(text: string, phone?: string | null) {
  return `https://wa.me/${phone ?? ""}?text=${encodeURIComponent(text)}`;
}

function withLink(text: string, link: string | null, name?: string) {
  const greeting = name ? `Yth. ${name},\n\n` : "";
  return greeting + text + (link ? `\n\nDetail dan absensi di aplikasi: ${link}` : "");
}

/** Bagikan teks undangan ke WhatsApp (pilih kontak/grup sendiri). */
export function WaShareAll({ text, meetingPath }: { text: string; meetingPath: string }) {
  return (
    <button
      type="button"
      className="btn-secondary w-full"
      onClick={() => {
        const link = `${window.location.origin}${meetingPath}`;
        window.open(waUrl(withLink(text, link)), "_blank", "noopener");
      }}
    >
      Bagikan ke WhatsApp (pilih kontak/grup)
    </button>
  );
}

/** Kirim undangan ke nomor WA satu peserta. Eksternal tidak diberi tautan aplikasi. */
export function WaSendButton({
  text,
  name,
  phone,
  internal,
  meetingPath,
}: {
  text: string;
  name: string;
  phone: string | null;
  internal: boolean;
  meetingPath: string;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(phone ?? "");
  const number = normalizeWa(value);

  const open = (n: string) => {
    const link = internal ? `${window.location.origin}${meetingPath}` : null;
    window.open(waUrl(withLink(text, link, name), n), "_blank", "noopener");
  };

  if (!editing && number) {
    return (
      <span className="inline-flex items-center gap-2">
        <button type="button" className="text-sm font-medium text-emerald-700 hover:underline" onClick={() => open(number)}>
          Kirim WA
        </button>
        <button type="button" className="text-xs text-slate-500 hover:underline" onClick={() => setEditing(true)}>
          ubah nomor
        </button>
      </span>
    );
  }
  return (
    <form
      className="inline-flex items-center gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (number) {
          setEditing(false);
          open(number);
        }
      }}
    >
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="08xx…"
        inputMode="tel"
        aria-label={`Nomor WhatsApp ${name}`}
        className="input w-32 py-1 text-xs"
      />
      <button type="submit" className="text-sm font-medium text-emerald-700 disabled:text-slate-400" disabled={!number}>
        Kirim
      </button>
    </form>
  );
}
