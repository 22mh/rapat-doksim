"use client";

import { useActionState } from "react";
import { FormMessage } from "@/components/form-message";
import { UNIT_LEVELS, type Unit } from "@/lib/units";
import { createUnit, updateUnit } from "./actions";

export function UnitForm({
  unit,
  parents,
}: {
  unit?: Unit;
  parents: { id: string; label: string }[];
}) {
  const [state, action, pending] = useActionState(unit ? updateUnit : createUnit, null);
  const prefix = unit ? `u-${unit.id}` : "baru";

  return (
    <form action={action} className="space-y-3">
      {unit && <input type="hidden" name="id" value={unit.id} />}
      <div>
        <label htmlFor={`${prefix}-name`} className="label">
          Nama unit
        </label>
        <input id={`${prefix}-name`} name="name" required defaultValue={unit?.name} className="input" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor={`${prefix}-code`} className="label">
            Kode
          </label>
          <input
            id={`${prefix}-code`}
            name="code"
            required
            defaultValue={unit?.code}
            placeholder="IGD"
            className="input uppercase"
          />
        </div>
        <div>
          <label htmlFor={`${prefix}-level`} className="label">
            Tingkat
          </label>
          <select id={`${prefix}-level`} name="level" required defaultValue={unit?.level ?? ""} className="input">
            <option value="" disabled>
              Pilih…
            </option>
            {UNIT_LEVELS.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor={`${prefix}-parent`} className="label">
          Unit induk
        </label>
        <select id={`${prefix}-parent`} name="parent_id" defaultValue={unit?.parent_id ?? ""} className="input">
          <option value="">(Tidak ada, unit tertinggi)</option>
          {parents
            .filter((p) => p.id !== unit?.id)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
        </select>
      </div>
      <FormMessage state={state} />
      <button type="submit" disabled={pending} className="btn-primary w-full">
        {pending ? "Menyimpan…" : unit ? "Simpan perubahan" : "Tambah unit"}
      </button>
    </form>
  );
}
