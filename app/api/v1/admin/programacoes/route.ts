import { NextResponse } from "next/server";
import { adminDatabaseError, adminError, readAdminBody, requireSameOrigin, uuidValue } from "@/lib/platform/admin-server";
import { PLATFORM_SCHEMA, platformConfigured } from "@/lib/platform/config";
import { createPlatformServerClient } from "@/lib/platform/server";

export const runtime = "nodejs";

const validDate = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value);

export async function POST(request: Request) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  if (!platformConfigured()) return adminError("unavailable", "Plataforma ainda não configurada.", 503);
  const body = await readAdminBody(request);
  const baseId = body?.baseId;
  const dataEnvio = body?.dataEnvio;
  const modoVolume = body?.modoVolume;
  const datas = body?.datas;
  if (!uuidValue(baseId) || !validDate(dataEnvio) ||
    (modoVolume !== "por_data" && modoVolume !== "total_periodo") ||
    !Array.isArray(datas) || datas.length < 1 || datas.length > 3 ||
    !datas.every((item) => item && typeof item === "object" && !Array.isArray(item) &&
      validDate((item as Record<string, unknown>).dataAlvo) &&
      Number.isInteger((item as Record<string, unknown>).bombeios) &&
      Number((item as Record<string, unknown>).bombeios) >= 1 &&
      Number((item as Record<string, unknown>).bombeios) <= 3)) {
    return adminError("invalid", "Confira base, data, modo e bombeios.", 422);
  }
  const supabase = await createPlatformServerClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return adminError("unauthorized", "Entre para publicar a programação.", 401);
  const { data, error } = await supabase.schema(PLATFORM_SCHEMA)
    .rpc("publicar_programacao", {
      p_base_id: baseId,
      p_data_envio: dataEnvio,
      p_modo_volume: modoVolume,
      p_datas: datas,
    });
  if (error) return adminDatabaseError(error);
  return NextResponse.json({ programacao: data },
    { status: 201, headers: { "Cache-Control": "no-store" } });
}
