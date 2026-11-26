import { NextResponse } from "next/server";
import { adminDatabaseError, adminError, readAdminBody, requireAdministrator, requireSameOrigin, uuidValue } from "@/lib/platform/admin-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const validDate = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value);
const validTime = (value: unknown): value is string =>
  typeof value === "string" && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value);

export async function GET(request: Request) {
  const auth = await requireAdministrator();
  if (!auth.ok) return auth.response;
  const baseId = new URL(request.url).searchParams.get("baseId");
  if (!uuidValue(baseId)) return adminError("invalid", "Informe uma base válida.", 422);
  const { data, error } = await auth.db.from("regras_operacionais")
    .select("id,base_id,vigencia_desde,horario_inicio,horario_corte")
    .eq("base_id", baseId).order("vigencia_desde", { ascending: false }).limit(30);
  if (error) return adminDatabaseError(error);
  return NextResponse.json({ regras: (data ?? []).map((rule) => ({
    id: rule.id,
    baseId: rule.base_id,
    vigenciaDesde: rule.vigencia_desde,
    horarioInicio: rule.horario_inicio,
    horarioFim: rule.horario_corte,
  })) }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const auth = await requireAdministrator();
  if (!auth.ok) return auth.response;
  const body = await readAdminBody(request);
  const baseId = body?.baseId;
  const vigenciaDesde = body?.vigenciaDesde;
  const horarioInicio = body?.horarioInicio;
  const horarioFim = body?.horarioFim;
  if (!uuidValue(baseId) || !validDate(vigenciaDesde) ||
    !validTime(horarioInicio) || !validTime(horarioFim) ||
    horarioInicio >= horarioFim) {
    return adminError("invalid", "Informe uma base, vigência futura e janela válida.", 422);
  }
  const { data, error } = await auth.db.rpc("admin_configurar_janela", {
    p_base_id: baseId,
    p_vigencia_desde: vigenciaDesde,
    p_horario_inicio: horarioInicio,
    p_horario_fim: horarioFim,
  });
  if (error) return adminDatabaseError(error);
  return NextResponse.json({ regra: data },
    { status: 201, headers: { "Cache-Control": "no-store" } });
}
