import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

/** Klien atas nama pemanggil (JWT dari header), tunduk RLS. */
export function userClient(req: Request): SupabaseClient {
  return createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Token akses pemanggil dari header Authorization ("Bearer <jwt>"). */
export function bearerToken(req: Request): string {
  const header = req.headers.get("Authorization") ?? "";
  return header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
}

/**
 * Klaim JWT pemanggil yang sudah diverifikasi. Token harus diberikan eksplisit:
 * klien di Edge Function tidak menyimpan sesi, sehingga getClaims() tanpa argumen
 * selalu kosong dan setiap pemanggil dianggap belum masuk.
 */
export async function callerClaims(req: Request): Promise<Record<string, unknown> | null> {
  const token = bearerToken(req);
  if (!token) return null;
  const { data, error } = await userClient(req).auth.getClaims(token);
  if (error || !data?.claims) return null;
  return data.claims as Record<string, unknown>;
}

/** Klien service role. Hanya dipakai setelah izin pemanggil diverifikasi. */
export function adminClient(): SupabaseClient {
  return createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
