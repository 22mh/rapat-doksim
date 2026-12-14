import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminGate } from "@/components/admin-gate";
import { PageHeader } from "@/components/page-header";
import { createClient } from "@/lib/supabase/server";
import { UNIT_LEVEL_LABEL, sortAsTree, type Unit } from "@/lib/units";
import { setUnitActive } from "./actions";
import { UnitForm } from "./unit-form";

export const metadata: Metadata = { title: "Unit kerja" };

export default function UnitPage() {
  return (
    <>
      <PageHeader
        title="Unit kerja"
        description="Hierarki direksi, komite, bagian/bidang, instalasi, dan unit kerja. Unit induk dapat membaca seluruh notulen unit di bawahnya."
      />
      <Suspense fallback={<p className="text-sm text-slate-500">Memuat…</p>}>
        <AdminGate>{() => <UnitList />}</AdminGate>
      </Suspense>
    </>
  );
}

async function UnitList() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("units")
    .select("id, parent_id, level, code, name, path, is_active");
  if (error) {
    return <p className="text-sm text-red-700">Gagal memuat unit.</p>;
  }
  const units = sortAsTree((data ?? []) as Unit[]);
  const options = units.map((u) => ({ id: u.id, label: `${"— ".repeat(u.depth)}${u.name}` }));

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
      <div className="card overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Nama unit</th>
              <th className="px-4 py-3">Kode</th>
              <th className="px-4 py-3">Tingkat</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {units.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                  Belum ada unit. Tambahkan unit tertinggi (mis. Direksi) terlebih dahulu.
                </td>
              </tr>
            )}
            {units.map((u) => (
              <tr key={u.id} className={u.is_active ? "" : "bg-slate-50 text-slate-400"}>
                <td className="px-4 py-3" style={{ paddingLeft: `${1 + u.depth * 1.25}rem` }}>
                  {u.name}
                </td>
                <td className="px-4 py-3 font-mono text-xs">{u.code}</td>
                <td className="px-4 py-3">{UNIT_LEVEL_LABEL[u.level]}</td>
                <td className="px-4 py-3">{u.is_active ? "Aktif" : "Nonaktif"}</td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-2">
                    <details className="relative">
                      <summary className="btn-secondary cursor-pointer list-none px-3 py-1">Ubah</summary>
                      <div className="absolute right-0 z-10 mt-2 w-80 rounded-lg border border-slate-200 bg-white p-4 shadow-lg">
                        <UnitForm
                          unit={u}
                          parents={options.filter((o) => !units.find((x) => x.id === o.id)?.path.includes(u.id))}
                        />
                      </div>
                    </details>
                    <form action={setUnitActive}>
                      <input type="hidden" name="id" value={u.id} />
                      <input type="hidden" name="active" value={String(!u.is_active)} />
                      <button type="submit" className="btn-secondary px-3 py-1">
                        {u.is_active ? "Nonaktifkan" : "Aktifkan"}
                      </button>
                    </form>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card h-fit p-5">
        <h2 className="mb-4 text-base font-semibold">Tambah unit</h2>
        <UnitForm parents={options} />
      </div>
    </div>
  );
}
