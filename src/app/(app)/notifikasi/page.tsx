import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { fmtDateTime } from "@/lib/meetings";
import { createClient } from "@/lib/supabase/server";
import { markAllRead, markRead } from "./actions";

export const metadata: Metadata = { title: "Notifikasi" };

type Row = {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string | null;
  created_at: string;
  read_at: string | null;
};

export default function NotifikasiPage() {
  return (
    <>
      <PageHeader
        title="Notifikasi"
        actions={
          <form action={markAllRead}>
            <button type="submit" className="btn-secondary">
              Tandai semua dibaca
            </button>
          </form>
        }
      />
      <Suspense fallback={<p className="text-sm text-slate-500">Memuat…</p>}>
        <List />
      </Suspense>
    </>
  );
}

async function List() {
  const supabase = await createClient();
  const { data } = await supabase
    .from("notifications")
    .select("id, type, title, body, link, created_at, read_at")
    .order("created_at", { ascending: false })
    .limit(100);
  const rows = (data ?? []) as Row[];
  if (rows.length === 0) {
    return <div className="card p-8 text-center text-sm text-slate-500">Belum ada notifikasi.</div>;
  }
  return (
    <ul className="space-y-2">
      {rows.map((n) => (
        <li key={n.id} className={`card p-4 ${n.read_at ? "" : "border-brand-100 bg-brand-50/40"}`}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="font-medium">
                {!n.read_at && <span className="mr-2 inline-block h-2 w-2 rounded-full bg-brand-600" aria-label="belum dibaca" />}
                {n.title}
              </p>
              <p className="mt-1 whitespace-pre-line text-sm text-slate-600">{n.body}</p>
              <p className="mt-2 text-xs text-slate-400">{fmtDateTime(n.created_at)} WIB</p>
            </div>
            <div className="flex gap-2">
              {n.link && (
                <Link href={n.link} className="btn-secondary px-3 py-1">
                  Buka
                </Link>
              )}
              {!n.read_at && (
                <form action={markRead}>
                  <input type="hidden" name="id" value={n.id} />
                  <button type="submit" className="btn-secondary px-3 py-1">
                    Dibaca
                  </button>
                </form>
              )}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
