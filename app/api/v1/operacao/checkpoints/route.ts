import { NextResponse } from "next/server";
import { adminError, readAdminBody, requireSameOrigin, uuidValue } from "@/lib/platform/admin-server";
import { operacaoDatabaseError, requireOperacao } from "@/lib/platform/operacao-server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const auth = await requireOperacao();
  if (!auth.ok) return auth.response;
  const body = await readAdminBody(request);
  if (!body || !uuidValue(body.pedidoId) ||
    (body.etapa !== "canal_cliente" && body.etapa !== "confirmacao_base") ||
    typeof body.ocorridoEm !== "string" || Number.isNaN(Date.parse(body.ocorridoEm)) ||
    (body.referencia != null && (typeof body.referencia !== "string" || body.referencia.length > 500))) {
    return adminError("invalid", "Confira etapa, data e referência.", 422);
  }
  const { data, error } = await auth.db.rpc("registrar_checkpoint_externo", {
    p_pedido_id: body.pedidoId,
    p_etapa: body.etapa,
    p_ocorrido_em: body.ocorridoEm,
    p_referencia: body.referencia ?? null,
  });
  if (error) return operacaoDatabaseError(error);
  return NextResponse.json({ checkpoint: data }, {
    status: 201, headers: { "Cache-Control": "private, no-store" },
  });
}
