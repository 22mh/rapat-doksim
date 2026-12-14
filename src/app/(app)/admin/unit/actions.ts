"use server";

import { revalidatePath } from "next/cache";
import { describeDbError, type ActionResult } from "@/lib/action-result";
import { UNIT_LEVELS } from "@/lib/units";
import { createClient } from "@/lib/supabase/server";

const LEVELS = new Set<string>(UNIT_LEVELS.map((l) => l.value));

function readUnitForm(formData: FormData) {
  const code = String(formData.get("code") ?? "").trim().toUpperCase();
  const name = String(formData.get("name") ?? "").trim();
  const level = String(formData.get("level") ?? "");
  const parent = String(formData.get("parent_id") ?? "");
  if (!code || !name) return { error: "Kode dan nama unit wajib diisi." } as const;
  if (!/^[A-Z0-9][A-Z0-9.-]{0,31}$/.test(code)) {
    return { error: "Kode hanya huruf besar, angka, titik, atau tanda hubung (maks. 32)." } as const;
  }
  if (!LEVELS.has(level)) return { error: "Pilih tingkat unit." } as const;
  return {
    values: { code, name, level, parent_id: parent || null },
  } as const;
}

// Semua aksi memakai sesi pengguna: RLS hanya mengizinkan Admin Pusat bersesi MFA.
export async function createUnit(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const parsed = readUnitForm(formData);
  if ("error" in parsed) return { ok: false, message: parsed.error ?? "" };
  const supabase = await createClient();
  const { error } = await supabase.from("units").insert(parsed.values);
  if (error) return { ok: false, message: describeDbError(error) };
  revalidatePath("/admin/unit");
  return { ok: true, message: `Unit ${parsed.values.name} ditambahkan.` };
}

export async function updateUnit(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const id = String(formData.get("id") ?? "");
  const parsed = readUnitForm(formData);
  if (!id) return { ok: false, message: "Unit tidak dikenal." };
  if ("error" in parsed) return { ok: false, message: parsed.error ?? "" };
  if (parsed.values.parent_id === id) {
    return { ok: false, message: "Unit tidak boleh menjadi induk dirinya sendiri." };
  }
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("units")
    .update(parsed.values)
    .eq("id", id)
    .select("id");
  if (error) return { ok: false, message: describeDbError(error) };
  if (!data?.length) return { ok: false, message: describeDbError({ code: "42501" }) };
  revalidatePath("/admin/unit");
  return { ok: true, message: "Perubahan disimpan." };
}

export async function setUnitActive(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const active = formData.get("active") === "true";
  const supabase = await createClient();
  await supabase.from("units").update({ is_active: active }).eq("id", id);
  revalidatePath("/admin/unit");
}
