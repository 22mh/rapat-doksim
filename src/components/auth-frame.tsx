import { BrandLogos, INSTANSI, RUMAH_SAKIT } from "./brand";

export function AuthFrame({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen">
      {/* Panel identitas (layar lebar) */}
      <aside className="relative hidden w-[44%] flex-col justify-between overflow-hidden bg-gradient-to-br from-brand-700 via-brand-600 to-brand-900 p-10 text-white lg:flex">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -bottom-24 h-80 w-80 rounded-full bg-accent-500/25 blur-2xl"
        />
        <div className="inline-flex w-fit rounded-2xl bg-white px-5 py-4 shadow-lg">
          <BrandLogos size="lg" />
        </div>
        <div className="relative max-w-md">
          <p className="text-sm font-medium tracking-wide text-white/80 uppercase">{INSTANSI}</p>
          <h2 className="mt-2 text-3xl leading-tight font-semibold">Dokumentasi Rapat</h2>
          <p className="mt-3 text-base text-white/85">
            Jadwal, undangan, absensi, notulen, dan tindak lanjut rapat {RUMAH_SAKIT} dalam satu tempat,
            terdokumentasi lengkap dan aman.
          </p>
        </div>
        <p className="relative text-sm text-white/70">Melayani Dengan Ikhlas</p>
      </aside>

      {/* Formulir */}
      <main className="flex flex-1 items-center justify-center bg-slate-50 px-4 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex flex-col items-center text-center">
            <div className="mb-5 lg:hidden">
              <BrandLogos size="md" />
            </div>
            <h1 className="text-xl font-semibold text-slate-900">{title}</h1>
            <p className="mt-1 text-sm text-slate-600">{subtitle}</p>
          </div>
          <div className="card border-t-4 border-t-brand-700 p-6">{children}</div>
          <p className="mt-6 text-center text-xs text-slate-500">
            {RUMAH_SAKIT} · {INSTANSI}
          </p>
        </div>
      </main>
    </div>
  );
}
