export const UNIT_LEVELS = [
  { value: "direksi", label: "Direksi" },
  { value: "komite", label: "Komite" },
  { value: "bagian_bidang", label: "Bagian/Bidang" },
  { value: "instalasi", label: "Instalasi" },
  { value: "unit_kerja", label: "Unit kerja" },
] as const;

export type UnitLevel = (typeof UNIT_LEVELS)[number]["value"];

export const UNIT_LEVEL_LABEL: Record<UnitLevel, string> = Object.fromEntries(
  UNIT_LEVELS.map((l) => [l.value, l.label]),
) as Record<UnitLevel, string>;

export type Unit = {
  id: string;
  parent_id: string | null;
  level: UnitLevel;
  code: string;
  name: string;
  path: string[];
  is_active: boolean;
};

/** Urutkan unit seperti pohon: induk diikuti turunannya. */
export function sortAsTree(units: Unit[]): (Unit & { depth: number })[] {
  const byId = new Map(units.map((u) => [u.id, u]));
  const key = (u: Unit) => u.path.map((id) => byId.get(id)?.name ?? "").join(" / ");
  return [...units]
    .sort((a, b) => key(a).localeCompare(key(b), "id"))
    .map((u) => ({ ...u, depth: u.path.length - 1 }));
}
