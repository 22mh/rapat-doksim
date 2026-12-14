"use client";

import { useEffect, useState, useTransition } from "react";
import { FormMessage } from "@/components/form-message";
import type { ActionResult } from "@/lib/action-result";
import { MEETING_TYPES, MEETING_TYPE_LABEL, PARTICIPANT_ROLES, PARTICIPANT_ROLE_LABEL } from "@/lib/meetings";
import { saveMeeting, searchPeople, type Person } from "./actions";
import type { ExternalParticipant, MeetingFormValues } from "./meeting-form-types";

type Option = { id: string; name: string };

const STEPS = ["Info dasar", "Agenda", "Peserta", "Klasifikasi", "Tinjau"] as const;

let keySeq = 0;
const newKey = () => `ext-${++keySeq}`;

export function MeetingWizard({
  meetingId,
  initial,
  organizerUnits,
  allUnits,
  lockedUnit,
}: {
  meetingId: string | null;
  initial: MeetingFormValues;
  organizerUnits: Option[];
  allUnits: Option[];
  lockedUnit?: Option;
}) {
  const [step, setStep] = useState(0);
  const [v, setV] = useState<MeetingFormValues>(initial);
  const [stepError, setStepError] = useState<string | null>(null);
  const [result, setResult] = useState<ActionResult>(null);
  const [pending, startTransition] = useTransition();

  const set = <K extends keyof MeetingFormValues>(key: K, value: MeetingFormValues[K]) =>
    setV((prev) => ({ ...prev, [key]: value }));

  function validate(s: number): string | null {
    if (s === 0) {
      if (!v.unit_id) return "Pilih unit penyelenggara.";
      if (!v.title.trim()) return "Judul rapat wajib diisi.";
      if (!v.date || !v.start_time || !v.end_time) return "Tanggal dan jam wajib diisi.";
      if (v.end_time <= v.start_time) return "Jam selesai harus setelah jam mulai.";
      if (!v.location.trim()) return "Lokasi wajib diisi.";
      if (v.online_link && !/^https:\/\//i.test(v.online_link)) return "Tautan daring harus diawali https://";
    }
    if (s === 1 && !v.agenda.some((a) => a.title.trim())) return "Isi minimal satu butir agenda.";
    if (s === 2) {
      if (v.internal.filter((p) => p.role === "notulis").length > 1) return "Notulis hanya boleh satu orang.";
      if (v.external.some((p) => !p.name.trim())) return "Nama peserta eksternal wajib diisi.";
      if (v.external.some((p) => p.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email))) {
        return "Email peserta eksternal tidak valid.";
      }
    }
    return null;
  }

  function go(target: number) {
    if (target > step) {
      for (let s = step; s < target; s++) {
        const err = validate(s);
        if (err) {
          setStep(s);
          setStepError(err);
          return;
        }
      }
    }
    setStepError(null);
    setStep(target);
  }

  function submit() {
    for (let s = 0; s < STEPS.length - 1; s++) {
      const err = validate(s);
      if (err) {
        setStep(s);
        setStepError(err);
        return;
      }
    }
    startTransition(async () => {
      const res = await saveMeeting(meetingId, v);
      if (res) setResult(res);
    });
  }

  return (
    <div className="card">
      <ol className="flex flex-wrap border-b border-slate-200 text-sm">
        {STEPS.map((label, i) => (
          <li key={label}>
            <button
              type="button"
              onClick={() => go(i)}
              aria-current={i === step ? "step" : undefined}
              className={`flex items-center gap-2 px-4 py-3 ${
                i === step ? "border-b-2 border-brand-600 font-medium text-brand-700" : "text-slate-500"
              }`}
            >
              <span
                className={`flex h-6 w-6 items-center justify-center rounded-full text-xs ${
                  i < step ? "bg-brand-600 text-white" : i === step ? "bg-brand-100 text-brand-700" : "bg-slate-100"
                }`}
              >
                {i + 1}
              </span>
              {label}
            </button>
          </li>
        ))}
      </ol>

      <div className="space-y-4 p-6">
        {step === 0 && (
          <BasicStep v={v} set={set} organizerUnits={organizerUnits} lockedUnit={lockedUnit} />
        )}
        {step === 1 && <AgendaStep v={v} set={set} />}
        {step === 2 && <ParticipantsStep v={v} set={set} />}
        {step === 3 && <ClassificationStep v={v} set={set} allUnits={allUnits} />}
        {step === 4 && <ReviewStep v={v} organizerUnits={organizerUnits} allUnits={allUnits} lockedUnit={lockedUnit} />}

        {stepError && (
          <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {stepError}
          </p>
        )}
        <FormMessage state={result} />

        <div className="flex justify-between border-t border-slate-100 pt-4">
          <button type="button" className="btn-secondary" disabled={step === 0} onClick={() => go(step - 1)}>
            Sebelumnya
          </button>
          {step < STEPS.length - 1 ? (
            <button type="button" className="btn-primary" onClick={() => go(step + 1)}>
              Berikutnya
            </button>
          ) : (
            <button type="button" className="btn-primary" disabled={pending} onClick={submit}>
              {pending ? "Menyimpan…" : meetingId ? "Simpan perubahan" : "Simpan sebagai draf"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

type StepProps = {
  v: MeetingFormValues;
  set: <K extends keyof MeetingFormValues>(key: K, value: MeetingFormValues[K]) => void;
};

function BasicStep({
  v,
  set,
  organizerUnits,
  lockedUnit,
}: StepProps & { organizerUnits: Option[]; lockedUnit?: Option }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="md:col-span-2">
        <label htmlFor="title" className="label">
          Judul rapat
        </label>
        <input id="title" className="input" value={v.title} onChange={(e) => set("title", e.target.value)} />
      </div>
      <div>
        <label htmlFor="unit" className="label">
          Unit penyelenggara
        </label>
        {lockedUnit ? (
          <input id="unit" className="input" value={lockedUnit.name} disabled />
        ) : (
          <select id="unit" className="input" value={v.unit_id} onChange={(e) => set("unit_id", e.target.value)}>
            <option value="">Pilih unit…</option>
            {organizerUnits.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        )}
        <p className="mt-1 text-xs text-slate-500">Nomor rapat dibuat otomatis dari kode unit ini.</p>
      </div>
      <div>
        <label htmlFor="type" className="label">
          Jenis rapat
        </label>
        <select
          id="type"
          className="input"
          value={v.type}
          onChange={(e) => set("type", e.target.value as MeetingFormValues["type"])}
        >
          {MEETING_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="date" className="label">
          Tanggal
        </label>
        <input id="date" type="date" className="input" value={v.date} onChange={(e) => set("date", e.target.value)} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="start" className="label">
            Mulai (WIB)
          </label>
          <input id="start" type="time" className="input" value={v.start_time} onChange={(e) => set("start_time", e.target.value)} />
        </div>
        <div>
          <label htmlFor="end" className="label">
            Selesai (WIB)
          </label>
          <input id="end" type="time" className="input" value={v.end_time} onChange={(e) => set("end_time", e.target.value)} />
        </div>
      </div>
      <div>
        <label htmlFor="location" className="label">
          Lokasi
        </label>
        <input id="location" className="input" value={v.location} onChange={(e) => set("location", e.target.value)} />
      </div>
      <div>
        <label htmlFor="online" className="label">
          Tautan rapat daring (opsional)
        </label>
        <input
          id="online"
          className="input"
          placeholder="https://"
          value={v.online_link}
          onChange={(e) => set("online_link", e.target.value)}
        />
      </div>
      <div className="md:col-span-2">
        <label htmlFor="desc" className="label">
          Keterangan (opsional)
        </label>
        <textarea
          id="desc"
          rows={3}
          className="input"
          value={v.description}
          onChange={(e) => set("description", e.target.value)}
        />
      </div>
    </div>
  );
}

function AgendaStep({ v, set }: StepProps) {
  const update = (i: number, patch: Partial<MeetingFormValues["agenda"][number]>) =>
    set(
      "agenda",
      v.agenda.map((a, j) => (j === i ? { ...a, ...patch } : a)),
    );
  const move = (i: number, d: -1 | 1) => {
    const next = [...v.agenda];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    set("agenda", next);
  };
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">Agenda menjadi kerangka notulen. Urutkan sesuai jalannya rapat.</p>
      {v.agenda.map((a, i) => (
        <div key={i} className="grid items-end gap-2 rounded-md border border-slate-200 p-3 md:grid-cols-[2rem_1fr_14rem_7rem_auto]">
          <span className="pb-2 text-sm font-medium text-slate-500">{i + 1}.</span>
          <div>
            <label htmlFor={`ag-${i}`} className="label">
              Pokok bahasan
            </label>
            <input id={`ag-${i}`} className="input" value={a.title} onChange={(e) => update(i, { title: e.target.value })} />
          </div>
          <div>
            <label htmlFor={`ag-p-${i}`} className="label">
              Penyaji
            </label>
            <input id={`ag-p-${i}`} className="input" value={a.presenter} onChange={(e) => update(i, { presenter: e.target.value })} />
          </div>
          <div>
            <label htmlFor={`ag-d-${i}`} className="label">
              Durasi (menit)
            </label>
            <input
              id={`ag-d-${i}`}
              type="number"
              min={1}
              className="input"
              value={a.duration_min}
              onChange={(e) => update(i, { duration_min: e.target.value })}
            />
          </div>
          <div className="flex gap-1 pb-0.5">
            <button type="button" className="btn-secondary px-2" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Naikkan">
              ↑
            </button>
            <button
              type="button"
              className="btn-secondary px-2"
              disabled={i === v.agenda.length - 1}
              onClick={() => move(i, 1)}
              aria-label="Turunkan"
            >
              ↓
            </button>
            <button
              type="button"
              className="btn-danger px-2"
              disabled={v.agenda.length === 1}
              onClick={() => set("agenda", v.agenda.filter((_, j) => j !== i))}
              aria-label="Hapus agenda"
            >
              ✕
            </button>
          </div>
        </div>
      ))}
      <button
        type="button"
        className="btn-secondary"
        onClick={() => set("agenda", [...v.agenda, { title: "", presenter: "", duration_min: "" }])}
      >
        Tambah agenda
      </button>
    </div>
  );
}

function ParticipantsStep({ v, set }: StepProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Person[]>([]);

  useEffect(() => {
    if (query.trim().length < 2) return;
    const handle = setTimeout(async () => setResults(await searchPeople(query)), 250);
    return () => clearTimeout(handle);
  }, [query]);

  const shown = query.trim().length < 2 ? [] : results;
  const chosen = new Set(v.internal.map((p) => p.id));

  const updateExt = (key: string, patch: Partial<ExternalParticipant>) =>
    set(
      "external",
      v.external.map((p) => (p.key === key ? { ...p, ...patch } : p)),
    );

  return (
    <div className="space-y-6">
      <section>
        <h3 className="mb-2 font-medium">Peserta internal</h3>
        <label htmlFor="cari" className="label">
          Cari pegawai (nama, NIP, atau unit)
        </label>
        <input id="cari" className="input" value={query} onChange={(e) => setQuery(e.target.value)} />
        {shown.length > 0 && (
          <ul className="mt-1 max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200 bg-white text-sm">
            {shown.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <span>
                  {p.full_name}
                  <span className="block text-xs text-slate-500">
                    {[p.jabatan, p.unit_name].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <button
                  type="button"
                  className="btn-secondary px-3 py-1"
                  disabled={chosen.has(p.id)}
                  onClick={() =>
                    set("internal", [...v.internal, { id: p.id, full_name: p.full_name, unit_name: p.unit_name, role: "peserta" }])
                  }
                >
                  {chosen.has(p.id) ? "Ditambahkan" : "Tambah"}
                </button>
              </li>
            ))}
          </ul>
        )}
        <ul className="mt-3 space-y-2">
          {v.internal.length === 0 && (
            <li className="text-sm text-slate-500">Anda otomatis tercatat sebagai penyelenggara. Tambahkan peserta lain.</li>
          )}
          {v.internal.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 px-3 py-2 text-sm">
              <span>
                {p.full_name}
                <span className="block text-xs text-slate-500">{p.unit_name}</span>
              </span>
              <span className="flex items-center gap-2">
                <select
                  aria-label={`Peran ${p.full_name}`}
                  className="input w-44"
                  value={p.role}
                  onChange={(e) =>
                    set(
                      "internal",
                      v.internal.map((x) => (x.id === p.id ? { ...x, role: e.target.value as typeof p.role } : x)),
                    )
                  }
                >
                  {PARTICIPANT_ROLES.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn-danger px-2"
                  aria-label={`Hapus ${p.full_name}`}
                  onClick={() => set("internal", v.internal.filter((x) => x.id !== p.id))}
                >
                  ✕
                </button>
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-slate-500">
          Tandai satu peserta sebagai Notulis. Pimpinan Rapat ditetapkan otomatis dari daftar hadir pada modul absensi.
        </p>
      </section>

      <section>
        <h3 className="mb-2 font-medium">Peserta eksternal</h3>
        <p className="mb-2 text-sm text-slate-600">
          Peserta eksternal hanya menerima undangan via email dan mengisi absensi lewat tautan; mereka tidak dapat membuka dokumen rapat.
        </p>
        <div className="space-y-2">
          {v.external.map((p) => (
            <div key={p.key} className="grid gap-2 rounded-md border border-slate-200 p-3 md:grid-cols-3">
              <input aria-label="Nama" placeholder="Nama lengkap" className="input" value={p.name} onChange={(e) => updateExt(p.key, { name: e.target.value })} />
              <input aria-label="Instansi" placeholder="Instansi" className="input" value={p.org} onChange={(e) => updateExt(p.key, { org: e.target.value })} />
              <input aria-label="Jabatan" placeholder="Jabatan" className="input" value={p.position} onChange={(e) => updateExt(p.key, { position: e.target.value })} />
              <input aria-label="Email" placeholder="Email" type="email" className="input" value={p.email} onChange={(e) => updateExt(p.key, { email: e.target.value })} />
              <input aria-label="Telepon" placeholder="Telepon" className="input" value={p.phone} onChange={(e) => updateExt(p.key, { phone: e.target.value })} />
              <div className="flex gap-2">
                <select
                  aria-label="Peran"
                  className="input"
                  value={p.role}
                  onChange={(e) => updateExt(p.key, { role: e.target.value as ExternalParticipant["role"] })}
                >
                  <option value="peserta">Peserta</option>
                  <option value="narasumber">Narasumber</option>
                </select>
                <button
                  type="button"
                  className="btn-danger px-2"
                  aria-label="Hapus peserta eksternal"
                  onClick={() => set("external", v.external.filter((x) => x.key !== p.key))}
                >
                  ✕
                </button>
              </div>
            </div>
          ))}
        </div>
        <button
          type="button"
          className="btn-secondary mt-2"
          onClick={() =>
            set("external", [
              ...v.external,
              { key: newKey(), name: "", org: "", position: "", email: "", phone: "", role: "peserta" },
            ])
          }
        >
          Tambah peserta eksternal
        </button>
      </section>
    </div>
  );
}

function ClassificationStep({ v, set, allUnits }: StepProps & { allUnits: Option[] }) {
  return (
    <div className="space-y-6">
      <fieldset>
        <legend className="label">Klasifikasi keamanan notulen</legend>
        <div className="grid gap-3 md:grid-cols-2">
          {(
            [
              ["terbuka", "Terbuka", "Dapat dibaca unit penyelenggara, unit induknya, dan peserta rapat."],
              ["rahasia", "Rahasia", "Hanya penyelenggara, notulis, pimpinan rapat, unit induk, dan pemegang izin Admin Pusat."],
            ] as const
          ).map(([value, label, help]) => (
            <label
              key={value}
              className={`cursor-pointer rounded-md border p-4 text-sm ${
                v.security_class === value ? "border-brand-600 bg-brand-50" : "border-slate-200"
              }`}
            >
              <input
                type="radio"
                name="security"
                value={value}
                checked={v.security_class === value}
                onChange={() => set("security_class", value)}
                className="mr-2"
              />
              <span className="font-medium">{label}</span>
              <span className="mt-1 block text-slate-600">{help}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="label">Unit penyelenggara bersama (rapat lintas unit, opsional)</legend>
        <div className="grid max-h-64 gap-1 overflow-y-auto rounded-md border border-slate-200 p-3 text-sm md:grid-cols-2">
          {allUnits
            .filter((u) => u.id !== v.unit_id)
            .map((u) => (
              <label key={u.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={v.co_unit_ids.includes(u.id)}
                  onChange={(e) =>
                    set(
                      "co_unit_ids",
                      e.target.checked ? [...v.co_unit_ids, u.id] : v.co_unit_ids.filter((id) => id !== u.id),
                    )
                  }
                />
                {u.name}
              </label>
            ))}
        </div>
      </fieldset>
    </div>
  );
}

function ReviewStep({
  v,
  organizerUnits,
  allUnits,
  lockedUnit,
}: {
  v: MeetingFormValues;
  organizerUnits: Option[];
  allUnits: Option[];
  lockedUnit?: Option;
}) {
  const unitName = lockedUnit?.name ?? organizerUnits.find((u) => u.id === v.unit_id)?.name;
  const rows: [string, React.ReactNode][] = [
    ["Judul", v.title],
    ["Unit penyelenggara", unitName],
    ["Jenis", MEETING_TYPE_LABEL[v.type]],
    ["Waktu", `${v.date.split("-").reverse().join("/")} · ${v.start_time}–${v.end_time} WIB`],
    ["Lokasi", [v.location, v.online_link].filter(Boolean).join(" · ")],
    ["Klasifikasi", v.security_class === "rahasia" ? "Rahasia" : "Terbuka"],
    [
      "Unit bersama",
      v.co_unit_ids.map((id) => allUnits.find((u) => u.id === id)?.name).join(", ") || "–",
    ],
    [
      "Agenda",
      <ol key="ag" className="list-decimal pl-5">
        {v.agenda.filter((a) => a.title.trim()).map((a, i) => (
          <li key={i}>{a.title}</li>
        ))}
      </ol>,
    ],
    [
      "Peserta internal",
      v.internal.map((p) => `${p.full_name} (${PARTICIPANT_ROLE_LABEL[p.role]})`).join(", ") || "Hanya Anda",
    ],
    ["Peserta eksternal", v.external.map((p) => `${p.name}${p.org ? `, ${p.org}` : ""}`).join("; ") || "–"],
  ];
  return (
    <div className="space-y-3">
      <dl className="divide-y divide-slate-100 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="grid gap-1 py-2 md:grid-cols-[12rem_1fr]">
            <dt className="text-slate-500">{label}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-slate-600">
        Rapat disimpan sebagai <strong>draf</strong>. Undangan baru terkirim saat Anda menekan &quot;Kirim undangan&quot; di halaman rapat.
      </p>
    </div>
  );
}
