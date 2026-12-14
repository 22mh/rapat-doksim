"use client";

import { useActionState } from "react";
import { FormMessage } from "@/components/form-message";
import { verifyChain } from "./actions";

export function VerifyButton() {
  const [state, action, pending] = useActionState(verifyChain, null);
  return (
    <form action={action} className="flex flex-col items-end gap-2">
      <button type="submit" disabled={pending} className="btn-secondary">
        {pending ? "Memverifikasi…" : "Verifikasi rantai hash"}
      </button>
      <FormMessage state={state} />
    </form>
  );
}
