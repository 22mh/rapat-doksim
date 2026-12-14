import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminGate } from "@/components/admin-gate";
import { PageHeader } from "@/components/page-header";
import { createClient } from "@/lib/supabase/server";
import { VerifyButton } from "./verify-button";

export const metadata: Metadata = { title: "Audit log" };

const ACTION_LABEL: Record<string, string> = {
  view: "Lihat",
  download: "Unduh",
  create: "Buat",
  update: "Ubah",
  delete: "Hapus",
  approve: "Setujui",
  reject: "Tolak",
  sign: "Tanda tangan",
  export: "Ekspor",
  print: "Cetak",
  grant: "Beri izin",
  revoke: "Cabut",
  destroy: "Musnahkan",
  login: "Masuk",
  logout: "Keluar",
  mfa: "Verifikasi MFA",
};

const PAGE_SIZE = 100;

type Row = {
  id: number;
  occurred_at: string;
  actor_name: string | null;
  actor_role: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  ip: string | null;
  new_data: unknown;
  old_data: unknown;
};

export default function AuditPage({ searchParams }: PageProps<"/admin/audit">) {
  return (
    <>
      <PageHeader
        title="Audit log"
        description="Catatan append-only seluruh akses dan perubahan. Tidak dapat diubah atau dihapus oleh siapa pun."
      />
      <Suspense fallback={<p className="text-sm text-slate-500">Memuat…</p>}>
        <AdminGate allowSimrs>{() => <AuditTable searchParams={searchParams} />}</AdminGate>
      </Suspense>
    </>
  );
}

async function AuditTable({ searchParams }: { searchParams: PageProps<"/admin/audit">["searchParams"] }) {
  const params = await searchParams;
  const action = typeof params.aksi === "string" ? params.aksi : "";
  const entity = typeof params.objek === "string" ? params.objek : "";
  const before = typeof params.sebelum === "string" ? Number(params.sebelum) : NaN;

  const supabase = await createClient();
  let query = supabase
    .from("audit_log_view")
    .select("id, occurred_at, actor_name, actor_role, action, entity_type, entity_id, ip, new_data, old_data")
    .order("id", { ascending: false })
    .limit(PAGE_SIZE);
  if (action) query = query.eq("action", action);
  if (entity) query = query.eq("entity_type", entity);
  if (Number.isFinite(before)) query = query.lt("id", before);
  const { data, error } = await query;
  if (error) return <p className="text-sm text-red-700">Gagal memuat audit log.</p>;
  const rows = (data ?? []) as Row[];

  const fmt = new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "medium",
    timeZone: "Asia/Jakarta",
  });
  const nextHref =
    rows.length === PAGE_SIZE
      ? `?${new URLSearchParams({ ...(action && { aksi: action }), ...(entity && { objek: entity }), sebelum: String(rows.at(-1)!.id) })}`
      : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <form className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="aksi" className="label">
              Aksi
            </label>
            <select id="aksi" name="aksi" defaultValue={action} className="input">
              <option value="">Semua</option>
              {Object.entries(ACTION_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="objek" className="label">
              Objek
            </label>
            <input id="objek" name="objek" defaultValue={entity} placeholder="mis. units" className="input" />
          </div>
          <button type="submit" className="btn-secondary">
            Terapkan
          </button>
        </form>
        <VerifyButton />
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">#</th>
              <th className="px-4 py-3">Waktu (WIB)</th>
              <th className="px-4 py-3">Pelaku</th>
              <th className="px-4 py-3">Aksi</th>
              <th className="px-4 py-3">Objek</th>
              <th className="px-4 py-3">IP</th>
              <th className="px-4 py-3">Rincian</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                  Tidak ada entri.
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <tr key={r.id} className="align-top">
                <td className="px-4 py-3 font-mono text-xs text-slate-500">{r.id}</td>
                <td className="whitespace-nowrap px-4 py-3">{fmt.format(new Date(r.occurred_at))}</td>
                <td className="px-4 py-3">
                  {r.actor_name ?? <span className="text-slate-500">Sistem</span>}
                  <span className="block text-xs text-slate-500">{r.actor_role}</span>
                </td>
                <td className="px-4 py-3">{ACTION_LABEL[r.action] ?? r.action}</td>
                <td className="px-4 py-3">
                  {r.entity_type}
                  <span className="block max-w-[12rem] truncate font-mono text-xs text-slate-500">{r.entity_id}</span>
                </td>
                <td className="px-4 py-3 font-mono text-xs">{r.ip || "–"}</td>
                <td className="px-4 py-3">
                  <details>
                    <summary className="cursor-pointer text-brand-700">Lihat</summary>
                    <pre className="mt-2 max-w-md overflow-x-auto rounded bg-slate-50 p-2 text-xs">
                      {JSON.stringify({ sebelum: r.old_data, sesudah: r.new_data }, null, 2)}
                    </pre>
                  </details>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {nextHref && (
        <a href={nextHref} className="btn-secondary">
          Entri lebih lama
        </a>
      )}
    </div>
  );
}
