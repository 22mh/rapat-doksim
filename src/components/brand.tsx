import Image from "next/image";

export const INSTANSI = "Pemerintah Kota Semarang";
export const RUMAH_SAKIT = "RSWN Kota Semarang";

/** Lambang Kota Semarang dan logo RSWN, berdampingan. */
export function BrandLogos({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const h = { sm: 32, md: 44, lg: 64 }[size];
  return (
    <div className="flex items-center gap-3">
      <Image
        src="/logo/lambang-semarang.png"
        alt="Lambang Kota Semarang"
        width={Math.round((h * 204) / 265)}
        height={h}
        priority
      />
      <span className="h-8 w-px bg-slate-200" aria-hidden="true" />
      <Image
        src="/logo/logo-rswn.png"
        alt="RSWN, Melayani Dengan Ikhlas"
        width={Math.round(((h * 0.8) * 800) / 231)}
        height={Math.round(h * 0.8)}
        priority
      />
    </div>
  );
}
