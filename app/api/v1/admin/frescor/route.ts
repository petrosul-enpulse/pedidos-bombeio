import { NextResponse } from "next/server";
import { adminDatabaseError, adminError, readAdminBody, requireAdministrator, requireSameOrigin, uuidValue } from "@/lib/platform/admin-server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const auth = await requireAdministrator();
  if (!auth.ok) return auth.response;
  const body = await readAdminBody(request);
  if (!body || !uuidValue(body.baseId) ||
    !Number.isInteger(body.limiteHoras) || Number(body.limiteHoras) < 1 || Number(body.limiteHoras) > 168) {
    return adminError("invalid", "Informe base e limite de frescor entre 1 e 168 horas.", 422);
  }
  const { data, error } = await auth.db.rpc("configurar_frescor", {
    p_base_id: body.baseId, p_limite_horas: body.limiteHoras,
  });
  if (error) return adminDatabaseError(error);
  return NextResponse.json({ parametro: data }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
