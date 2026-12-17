type Agenda = { agenda_item_id?: string; title: string; pembahasan: string; keputusan: string };
export type MinutesBody = { pembukaan?: string; agenda?: Agenda[]; lain_lain?: string; penutup?: string };

function Para({ text }: { text?: string }) {
  if (!text || !text.trim()) return <p className="text-sm italic text-slate-400">Tidak diisi.</p>;
  return <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800">{text}</p>;
}

/** Isi notulen hanya-baca (untuk persetujuan dan dokumen final). */
export function MinutesView({ content }: { content: MinutesBody }) {
  return (
    <div className="space-y-5">
      <section>
        <h3 className="mb-1 font-semibold">Pembukaan</h3>
        <Para text={content.pembukaan} />
      </section>
      {(content.agenda ?? []).map((a, i) => (
        <section key={a.agenda_item_id ?? i} className="break-inside-avoid">
          <h3 className="mb-1 font-semibold">
            Agenda {i + 1}. {a.title}
          </h3>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Pembahasan</p>
          <Para text={a.pembahasan} />
          <p className="mt-2 text-xs font-medium uppercase tracking-wide text-slate-500">Keputusan</p>
          <Para text={a.keputusan} />
        </section>
      ))}
      <section>
        <h3 className="mb-1 font-semibold">Lain-lain</h3>
        <Para text={content.lain_lain} />
      </section>
      <section>
        <h3 className="mb-1 font-semibold">Penutup</h3>
        <Para text={content.penutup} />
      </section>
    </div>
  );
}
