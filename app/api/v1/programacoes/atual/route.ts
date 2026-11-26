import { NextResponse } from "next/server";
import { adminDatabaseError, adminError, uuidValue } from "@/lib/platform/admin-server";
import { PLATFORM_SCHEMA, platformConfigured } from "@/lib/platform/config";
import { createPlatformServerClient } from "@/lib/platform/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!platformConfigured()) return adminError("unavailable", "Plataforma ainda não configurada.", 503);
  const baseId = new URL(request.url).searchParams.get("baseId");
  if (!uuidValue(baseId)) return adminError("invalid", "Informe uma base válida.", 422);
  const supabase = await createPlatformServerClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return adminError("unauthorized", "Entre para consultar a programação.", 401);
  const { data, error } = await supabase.schema(PLATFORM_SCHEMA)
    .rpc("programacao_atual", { p_base_id: baseId });
  if (error) return adminDatabaseError(error);
  return NextResponse.json({ programacao: data ?? null },
    { headers: { "Cache-Control": "private, no-store" } });
}
