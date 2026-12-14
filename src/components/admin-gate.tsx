import { getAccess, isAdmin, isSimrs, type Access } from "@/lib/access";

/** Tampilkan isi hanya untuk Admin Pusat (atau SIMRS bila diizinkan). RLS tetap menjadi penjaga utama. */
export async function AdminGate({
  allowSimrs = false,
  children,
}: {
  allowSimrs?: boolean;
  children: (access: Access) => React.ReactNode;
}) {
  const access = await getAccess();
  const allowed = access && (isAdmin(access) || (allowSimrs && isSimrs(access)));
  if (!access || !allowed) {
    return (
      <div className="card max-w-xl p-6 text-sm text-slate-700">
        Halaman ini hanya untuk {allowSimrs ? "Admin Pusat dan Petugas SIMRS" : "Admin Pusat"}{" "}
        dengan sesi verifikasi dua langkah.
      </div>
    );
  }
  return <>{children(access)}</>;
}
