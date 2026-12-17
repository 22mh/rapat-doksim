import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getMeeting } from "@/lib/meeting-data";
import { fmtDate, fmtTime } from "@/lib/meetings";
import { createClient } from "@/lib/supabase/server";
import type { MinutesState } from "../notulen/types";
import { DeleteButton, DownloadButton, ExemptionForms, Uploader } from "./file-forms";

export const metadata: Metadata = { title: "Lampiran dan foto" };

export default function BerkasPage({ params }: PageProps<"/rapat/[id]/berkas">) {
  return (
    <Suspense fallback={<p className="text-sm text-slate-500">Memuat…</p>}>
      <Berkas params={params} />
    </Suspense>
  );
}

type FileRow = {
  id: string;
  kind: "materi" | "lampiran" | "foto";
  file_name: string;
  mime: string;
  size_bytes: number;
  caption: string | null;
  created_at: string;
  uploaded_by: string | null;
  uploader: { full_name: string } | null;
};

const fmtSize = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

async function Berkas({ params }: { params: PageProps<"/rapat/[id]/berkas">["params"] }) {
  const { id } = await params;
  const meeting = await getMeeting(id);
  if (!meeting) notFound();
  const supabase = await createClient();
  const { data: stateData } = await supabase.rpc("minutes_state", { p_meeting: id });
  const state = stateData as MinutesState | null;
  if (!state) notFound();
  const { data: manageData } = await supabase.rpc("can_manage_meeting", { p_id: id });
  const canManage = manageData === true;

  const { data } = await supabase
    .from("attachments")
    .select("id, kind, file_name, mime, size_bytes, caption, created_at, uploaded_by, uploader:profiles!attachments_uploaded_by_fkey(full_name)")
    .eq("meeting_id", id)
    .in("kind", ["materi", "lampiran", "foto"])
    .eq("status", "aktif")
    .is("deleted_at", null)
    .order("created_at");
  const files = (data ?? []) as unknown as FileRow[];
  const photos = files.filter((f) => f.kind === "foto");
  const docs = files.filter((f) => f.kind !== "foto");

  // Pratinjau foto lewat signed URL berumur pendek (tiap pembukaan tercatat audit "view").
  let thumbs: Record<string, string> = {};
  if (photos.length > 0) {
    const { data: urls } = await supabase.functions.invoke("files", {
      body: { action: "urls", ids: photos.slice(0, 50).map((p) => p.id), mode: "view" },
    });
    thumbs = (urls as { urls?: Record<string, string> } | null)?.urls ?? {};
  }

  const { data: claims } = await supabase.auth.getClaims();
  const me = claims?.claims?.sub;
  // Sama dengan aturan RPC delete_attachment: boleh dihapus selama notulen belum diajukan.
  const deletable = state.status === "draf" || state.status === "revisi";
  const canDelete = (uploadedBy: string | null) => deletable && (uploadedBy === me || canManage);
  const uploadKinds = [
    ...(canManage && ["draf", "terjadwal", "berlangsung", "notulensi"].includes(meeting.status) ? (["materi"] as const) : []),
    ...(state.can_upload ? (["lampiran", "foto"] as const) : []),
  ];

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/rapat/${id}`} className="text-sm text-brand-700 hover:underline">
          ← {meeting.title}
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">Lampiran dan foto</h1>
        <p className="text-sm text-slate-600">
          Berkas disimpan privat. Setiap pembukaan dan unduhan tercatat di audit log.{" "}
          {deletable
            ? "Pengunggah atau penyelenggara dapat menghapus berkas sampai notulen diajukan."
            : "Notulen sudah diajukan atau disahkan, sehingga berkas dikunci dan tidak dapat dihapus."}
        </p>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_20rem]">
        <div className="space-y-6">
          <section className="card p-5">
            <h2 className="mb-3 font-semibold">Foto kegiatan ({photos.length})</h2>
            {!state.can_view ? (
              <p className="text-sm text-slate-500">Foto hanya dapat dilihat oleh yang berhak membaca notulen.</p>
            ) : photos.length === 0 ? (
              <p className="text-sm text-slate-500">
                {state.photo_exempt ? `Dikecualikan: ${state.photo_exempt_reason}` : "Belum ada foto."}
              </p>
            ) : (
              <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                {photos.map((p) => (
                  <li key={p.id} className="space-y-1">
                    {thumbs[p.id] ? (
                      // eslint-disable-next-line @next/next/no-img-element -- signed URL sementara dari Storage privat
                      <img src={thumbs[p.id]} alt={p.caption ?? p.file_name} className="aspect-video w-full rounded-md object-cover" />
                    ) : (
                      <div className="aspect-video w-full rounded-md bg-slate-100" />
                    )}
                    <p className="text-xs text-slate-600">{p.caption ?? p.file_name}</p>
                    <div className="flex gap-3">
                      <DownloadButton id={p.id} />
                      {canDelete(p.uploaded_by) && <DeleteButton meetingId={id} id={p.id} name={p.caption ?? p.file_name} />}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card overflow-x-auto">
            <h2 className="px-5 pt-5 font-semibold">Materi dan lampiran ({docs.length})</h2>
            {docs.length === 0 ? (
              <p className="px-5 pb-5 pt-2 text-sm text-slate-500">Belum ada berkas.</p>
            ) : (
              <table className="mt-3 w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-2">Berkas</th>
                    <th className="px-5 py-2">Jenis</th>
                    <th className="px-5 py-2">Diunggah</th>
                    <th className="px-5 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {docs.map((f) => (
                    <tr key={f.id}>
                      <td className="px-5 py-2">
                        {f.file_name}
                        <span className="block text-xs text-slate-500">
                          {fmtSize(f.size_bytes)}
                          {f.caption && ` · ${f.caption}`}
                        </span>
                      </td>
                      <td className="px-5 py-2">{f.kind === "materi" ? "Materi" : "Lampiran"}</td>
                      <td className="px-5 py-2 text-slate-600">
                        {f.uploader?.full_name}
                        <span className="block text-xs">
                          {fmtDate(f.created_at)} {fmtTime(f.created_at)}
                        </span>
                      </td>
                      <td className="space-x-3 px-5 py-2 text-right">
                        <DownloadButton id={f.id} />
                        {(f.kind === "materi" ? deletable && canManage : canDelete(f.uploaded_by)) && (
                          <DeleteButton meetingId={id} id={f.id} name={f.file_name} />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>

        <aside className="space-y-6">
          {uploadKinds.length > 0 && <Uploader meetingId={id} kinds={[...uploadKinds]} />}
          {(state.can_write || state.is_admin) && !state.photo_exempt && photos.length === 0 && (
            <ExemptionForms meetingId={id} canRequest={state.can_write} isAdmin={state.is_admin} />
          )}
        </aside>
      </div>
    </div>
  );
}
