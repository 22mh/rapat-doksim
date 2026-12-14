import { STATUS_META, type MeetingStatus, type SecurityClass } from "@/lib/meetings";

export function StatusBadge({ status }: { status: MeetingStatus }) {
  const meta = STATUS_META[status];
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${meta.className}`}>
      {meta.label}
    </span>
  );
}

export function SecurityBadge({ value }: { value: SecurityClass }) {
  return value === "rahasia" ? (
    <span className="inline-flex rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">
      RAHASIA
    </span>
  ) : (
    <span className="inline-flex rounded-full border border-slate-300 px-2 py-0.5 text-xs text-slate-600">
      Terbuka
    </span>
  );
}
