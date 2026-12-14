"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

type Item = { href: string; label: string; soon?: boolean };

const MAIN: Item[] = [
  { href: "/", label: "Dashboard" },
  { href: "/rapat", label: "Rapat", soon: true },
  { href: "/persetujuan", label: "Persetujuan", soon: true },
  { href: "/tindak-lanjut", label: "Tindak lanjut", soon: true },
  { href: "/arsip", label: "Arsip", soon: true },
  { href: "/laporan", label: "Laporan", soon: true },
];

export function SideNav({ showAdmin, showAudit }: { showAdmin: boolean; showAudit: boolean }) {
  const pathname = usePathname();
  const admin: Item[] = [
    ...(showAdmin
      ? [
          { href: "/admin/unit", label: "Unit kerja" },
          { href: "/admin/pengguna", label: "Pengguna dan peran" },
        ]
      : []),
    ...(showAudit ? [{ href: "/admin/audit", label: "Audit log" }] : []),
  ];

  return (
    <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-4" aria-label="Navigasi utama">
      <NavGroup items={MAIN} pathname={pathname} />
      {admin.length > 0 && <NavGroup title="Administrasi" items={admin} pathname={pathname} />}
    </nav>
  );
}

function NavGroup({ title, items, pathname }: { title?: string; items: Item[]; pathname: string }) {
  return (
    <div>
      {title && (
        <p className="mb-1 px-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
          {title}
        </p>
      )}
      <ul className="space-y-0.5">
        {items.map((item) => {
          const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          if (item.soon) {
            return (
              <li key={item.href}>
                <span className="flex items-center justify-between rounded-md px-2 py-2 text-sm text-slate-400">
                  {item.label}
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium">
                    segera
                  </span>
                </span>
              </li>
            );
          }
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`block rounded-md px-2 py-2 text-sm ${
                  active
                    ? "bg-brand-50 font-medium text-brand-700"
                    : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
