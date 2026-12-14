"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

type Item = { href: string; label: string; soon?: boolean; badge?: number };

const MAIN: Item[] = [
  { href: "/", label: "Dashboard" },
  { href: "/rapat", label: "Rapat" },
  { href: "/persetujuan", label: "Persetujuan", soon: true },
  { href: "/tindak-lanjut", label: "Tindak lanjut", soon: true },
  { href: "/arsip", label: "Arsip", soon: true },
  { href: "/laporan", label: "Laporan", soon: true },
];

export function SideNav({
  showAdmin,
  showAudit,
  unread,
}: {
  showAdmin: boolean;
  showAudit: boolean;
  unread: number;
}) {
  const pathname = usePathname();
  const main: Item[] = [
    MAIN[0],
    { href: "/notifikasi", label: "Notifikasi", badge: unread },
    ...MAIN.slice(1),
  ];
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
      <NavGroup items={main} pathname={pathname} />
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
                <span className="flex items-center justify-between">
                  {item.label}
                  {item.badge ? (
                    <span className="rounded-full bg-brand-600 px-1.5 text-xs font-semibold text-white">
                      {item.badge > 99 ? "99+" : item.badge}
                      <span className="sr-only"> belum dibaca</span>
                    </span>
                  ) : null}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
