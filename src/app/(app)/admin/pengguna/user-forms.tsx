"use client";

import { useActionState, useState } from "react";
import { FormMessage } from "@/components/form-message";
import { normalizeWa } from "@/app/(app)/rapat/[id]/undangan/wa-share";
import {
  approveAccountRequest,
  createRecoveryLink,
  grantRole,
  inviteUser,
  rejectAccountRequest,
  resetMfa,
  setUserActive,
  updateProfile,
} from "./actions";

export type UnitOption = { id: string; label: string };
export type RoleOption = { code: string; name: string };

const GLOBAL_ROLES = new Set(["admin_pusat", "simrs"]);

/** Tautan sekali pakai untuk disampaikan Admin sendiri: salin atau kirim lewat WhatsApp. */
function ShareLink({ link, phone, purpose }: { link: string; phone?: string | null; purpose: string }) {
  const [copied, setCopied] = useState(false);
  const wa = normalizeWa(phone);
  const text = `${purpose}\n\n${link}\n\nTautan berlaku sekali pakai. Jangan bagikan ke orang lain.`;
  return (
    <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3">
      <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} className="input text-xs" aria-label="Tautan" />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-secondary"
          onClick={async () => {
            await navigator.clipboard.writeText(link);
            setCopied(true);
          }}
        >
          {copied ? "Tersalin" : "Salin tautan"}
        </button>
        <a
          href={`https://wa.me/${wa ?? ""}?text=${encodeURIComponent(text)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-secondary"
        >
          {wa ? "Kirim lewat WhatsApp" : "Bagikan ke WhatsApp"}
        </a>
      </div>
    </div>
  );
}

function UnitSelect({
  id,
  name = "unit_id",
  units,
  defaultValue,
  emptyLabel,
}: {
  id: string;
  name?: string;
  units: UnitOption[];
  defaultValue?: string | null;
  emptyLabel: string;
}) {
  return (
    <select id={id} name={name} defaultValue={defaultValue ?? ""} className="input">
      <option value="">{emptyLabel}</option>
      {units.map((u) => (
        <option key={u.id} value={u.id}>
          {u.label}
        </option>
      ))}
    </select>
  );
}

export function InviteForm({ units, roles }: { units: UnitOption[]; roles: RoleOption[] }) {
  const [state, action, pending] = useActionState(inviteUser, null);
  return (
    <form action={action} className="space-y-3">
      <div>
        <label htmlFor="inv-name" className="label">
          Nama lengkap
        </label>
        <input id="inv-name" name="full_name" required className="input" />
      </div>
      <div>
        <label htmlFor="inv-email" className="label">
          Email
        </label>
        <input id="inv-email" name="email" type="email" required className="input" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="inv-nip" className="label">
            NIP
          </label>
          <input id="inv-nip" name="nip" className="input" />
        </div>
        <div>
          <label htmlFor="inv-jabatan" className="label">
            Jabatan
          </label>
          <input id="inv-jabatan" name="jabatan" className="input" />
        </div>
      </div>
      <div>
        <label htmlFor="inv-unit" className="label">
          Unit
        </label>
        <UnitSelect id="inv-unit" units={units} emptyLabel="Pilih unit…" />
      </div>
      <div>
        <label htmlFor="inv-role" className="label">
          Peran awal
        </label>
        <select id="inv-role" name="role" defaultValue="peserta" className="input">
          <option value="">(Tanpa peran)</option>
          {roles.map((r) => (
            <option key={r.code} value={r.code}>
              {r.name}
            </option>
          ))}
        </select>
        <p className="mt-1 text-xs text-slate-500">Peran unit berlaku pada unit yang dipilih di atas.</p>
      </div>
      <FormMessage state={state} />
      {state?.link && (
        <ShareLink link={state.link} purpose="Akun Dokumentasi Rapat RSWN Anda sudah dibuat. Buka tautan ini untuk mengatur kata sandi:" />
      )}
      <button type="submit" disabled={pending} className="btn-primary w-full">
        {pending ? "Mengirim…" : "Kirim undangan akun"}
      </button>
    </form>
  );
}

export function ProfileForm({
  user,
  units,
}: {
  user: { id: string; full_name: string; nip: string | null; jabatan: string | null; phone: string | null; unit_id: string | null };
  units: UnitOption[];
}) {
  const [state, action, pending] = useActionState(updateProfile, null);
  const p = `pf-${user.id}`;
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="id" value={user.id} />
      <div>
        <label htmlFor={`${p}-name`} className="label">
          Nama lengkap
        </label>
        <input id={`${p}-name`} name="full_name" defaultValue={user.full_name} required className="input" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor={`${p}-nip`} className="label">
            NIP
          </label>
          <input id={`${p}-nip`} name="nip" defaultValue={user.nip ?? ""} className="input" />
        </div>
        <div>
          <label htmlFor={`${p}-jabatan`} className="label">
            Jabatan
          </label>
          <input id={`${p}-jabatan`} name="jabatan" defaultValue={user.jabatan ?? ""} className="input" />
        </div>
      </div>
      <div>
        <label htmlFor={`${p}-phone`} className="label">
          Nomor HP / WhatsApp
        </label>
        <input
          id={`${p}-phone`}
          name="phone"
          inputMode="tel"
          maxLength={20}
          placeholder="08xx…"
          defaultValue={user.phone ?? ""}
          className="input"
        />
      </div>
      <div>
        <label htmlFor={`${p}-unit`} className="label">
          Unit
        </label>
        <UnitSelect id={`${p}-unit`} units={units} defaultValue={user.unit_id} emptyLabel="(Belum diatur)" />
      </div>
      <FormMessage state={state} />
      <button type="submit" disabled={pending} className="btn-primary">
        {pending ? "Menyimpan…" : "Simpan profil"}
      </button>
    </form>
  );
}

export function GrantRoleForm({
  userId,
  units,
  roles,
}: {
  userId: string;
  units: UnitOption[];
  roles: RoleOption[];
}) {
  const [state, action, pending] = useActionState(grantRole, null);
  const p = `gr-${userId}`;
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="user_id" value={userId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`${p}-role`} className="label">
            Peran
          </label>
          <select id={`${p}-role`} name="role" required defaultValue="" className="input">
            <option value="" disabled>
              Pilih…
            </option>
            {roles.map((r) => (
              <option key={r.code} value={r.code}>
                {r.name}
                {GLOBAL_ROLES.has(r.code) ? " (global)" : ""}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${p}-unit`} className="label">
            Lingkup unit
          </label>
          <UnitSelect id={`${p}-unit`} units={units} emptyLabel="Semua unit (global)" />
        </div>
      </div>
      <FormMessage state={state} />
      <button type="submit" disabled={pending} className="btn-secondary">
        {pending ? "Menyimpan…" : "Beri peran"}
      </button>
    </form>
  );
}

export function AccountActions({ userId, active, phone }: { userId: string; active: boolean; phone?: string | null }) {
  const [activeState, activeAction, activePending] = useActionState(setUserActive, null);
  const [mfaState, mfaAction, mfaPending] = useActionState(resetMfa, null);
  const [linkState, linkAction, linkPending] = useActionState(createRecoveryLink, null);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <form action={activeAction}>
          <input type="hidden" name="user_id" value={userId} />
          <input type="hidden" name="active" value={String(!active)} />
          <button type="submit" disabled={activePending} className={active ? "btn-danger" : "btn-secondary"}>
            {active ? "Nonaktifkan akun" : "Aktifkan akun"}
          </button>
        </form>
        <form
          action={mfaAction}
          onSubmit={(e) => {
            if (!confirm("Reset MFA pengguna ini? Pengguna harus mendaftarkan ulang aplikasi autentikator.")) {
              e.preventDefault();
            }
          }}
        >
          <input type="hidden" name="user_id" value={userId} />
          <button type="submit" disabled={mfaPending} className="btn-secondary">
            Reset MFA
          </button>
        </form>
        <form action={linkAction}>
          <input type="hidden" name="user_id" value={userId} />
          <button type="submit" disabled={linkPending} className="btn-secondary">
            {linkPending ? "Membuat…" : "Tautan atur ulang sandi"}
          </button>
        </form>
      </div>
      <FormMessage state={activeState} />
      <FormMessage state={mfaState} />
      <FormMessage state={linkState} />
      {linkState?.link && (
        <ShareLink
          link={linkState.link}
          phone={phone}
          purpose="Tautan untuk mengatur ulang kata sandi akun Dokumentasi Rapat RSWN Anda:"
        />
      )}
    </div>
  );
}

export type AccountRequest = {
  id: string;
  email: string;
  full_name: string;
  nip: string | null;
  jabatan: string | null;
  phone: string | null;
  unit_id: string | null;
  note: string | null;
  created_at: string;
};

export function AccountRequestCard({
  request,
  unitLabel,
  units,
  roles,
}: {
  request: AccountRequest;
  unitLabel: string;
  units: UnitOption[];
  roles: RoleOption[];
}) {
  const [approveState, approveAction, approvePending] = useActionState(approveAccountRequest, null);
  const [rejectState, rejectAction, rejectPending] = useActionState(rejectAccountRequest, null);
  const p = `ar-${request.id}`;
  const done = approveState?.ok || rejectState?.ok;
  return (
    <div className="rounded-lg border border-amber-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">{request.full_name}</p>
          <p className="text-sm text-slate-600">{request.email}</p>
          <p className="mt-1 text-xs text-slate-500">
            {[request.jabatan, request.nip && `NIP ${request.nip}`, request.phone, unitLabel].filter(Boolean).join(" · ")}
          </p>
          {request.note && <p className="mt-1 text-sm text-slate-700">“{request.note}”</p>}
        </div>
        <p className="text-xs text-slate-400">
          {new Date(request.created_at).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}
        </p>
      </div>
      {done ? (
        <div className="mt-3 space-y-2">
          <FormMessage state={approveState?.ok ? approveState : rejectState} />
          {approveState?.link && (
            <ShareLink
              link={approveState.link}
              phone={request.phone}
              purpose="Permohonan akun Dokumentasi Rapat RSWN Anda disetujui. Buka tautan ini untuk mengatur kata sandi:"
            />
          )}
        </div>
      ) : (
        <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_16rem]">
          <form action={approveAction} className="space-y-2">
            <input type="hidden" name="request_id" value={request.id} />
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <label htmlFor={`${p}-unit`} className="label">
                  Unit
                </label>
                <UnitSelect id={`${p}-unit`} units={units} defaultValue={request.unit_id} emptyLabel="Pilih unit…" />
              </div>
              <div>
                <label htmlFor={`${p}-role`} className="label">
                  Peran awal
                </label>
                <select id={`${p}-role`} name="role" defaultValue="peserta" className="input">
                  <option value="">(Tanpa peran)</option>
                  {roles
                    .filter((r) => !GLOBAL_ROLES.has(r.code))
                    .map((r) => (
                      <option key={r.code} value={r.code}>
                        {r.name}
                      </option>
                    ))}
                </select>
              </div>
            </div>
            <FormMessage state={approveState} />
            {approveState?.link && <ShareLink link={approveState.link} phone={request.phone} purpose="Buka tautan ini untuk mengatur kata sandi akun Dokumentasi Rapat RSWN Anda:" />}
            <button type="submit" disabled={approvePending} className="btn-primary">
              {approvePending ? "Memproses…" : "Setujui dan kirim undangan"}
            </button>
          </form>
          <form action={rejectAction} className="space-y-2">
            <input type="hidden" name="request_id" value={request.id} />
            <label htmlFor={`${p}-note`} className="label">
              Alasan penolakan
            </label>
            <input id={`${p}-note`} name="note" maxLength={500} required className="input" />
            <FormMessage state={rejectState} />
            <button type="submit" disabled={rejectPending} className="btn-secondary">
              {rejectPending ? "Memproses…" : "Tolak"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
