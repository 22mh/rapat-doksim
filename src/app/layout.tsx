import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Dokumentasi Rapat",
    template: "%s · Dokumentasi Rapat",
  },
  description: "Manajemen dan dokumentasi rapat terintegrasi",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="id" className="h-full">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
