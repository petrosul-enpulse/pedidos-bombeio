import { NextResponse } from "next/server";
import { adminError, readAdminBody, requireSameOrigin, uuidValue } from "@/lib/platform/admin-server";
import { operacaoDatabaseError, requireOperacao } from "@/lib/platform/operacao-server";

export const runtime = "nodejs";

const decimal = (value: unknown) => typeof value === "string" && /^(?:0|[1-9]\d{0,8})(?:\.\d{1,3})?$/.test(value);

export async function POST(request: Request) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const auth = await requireOperacao();
  if (!auth.ok) return auth.response;
  const body = await readAdminBody(request);
  if (!body || !uuidValue(body.clienteId) || !uuidValue(body.baseId) ||
    typeof body.produtoCodigo !== "string" || body.produtoCodigo.length > 40 ||
    typeof body.dataReferencia !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.dataReferencia) ||
    !decimal(body.saldoM3) ||
    (body.saidaMediaDiaM3 != null && !decimal(body.saidaMediaDiaM3)) ||
    (body.saidaMediaDiaM3 == null) !== (body.periodoMediaDias == null) ||
    (body.periodoMediaDias != null &&
      (typeof body.periodoMediaDias !== "number" || !Number.isInteger(body.periodoMediaDias) ||
        body.periodoMediaDias < 1 || body.periodoMediaDias > 365)) ||
    typeof body.origem !== "string" || body.origem.trim().length < 2 || body.origem.length > 120 ||
    typeof body.coletadoEm !== "string" || Number.isNaN(Date.parse(body.coletadoEm)) ||
    (body.observacao != null && (typeof body.observacao !== "string" || body.observacao.length > 1000))) {
    return adminError("invalid", "Confira produto, volumes, data, período e origem.", 422);
  }
  const { data, error } = await auth.db.rpc("registrar_snapshot_operacional", {
    p_cliente_id: body.clienteId,
    p_base_id: body.baseId,
    p_produto_codigo: body.produtoCodigo,
    p_data_referencia: body.dataReferencia,
    p_saldo_m3: body.saldoM3,
    p_saida_media_dia_m3: body.saidaMediaDiaM3 ?? null,
    p_periodo_media_dias: body.periodoMediaDias ?? null,
    p_origem: body.origem.trim(),
    p_coletado_em: body.coletadoEm,
    p_observacao: body.observacao ?? null,
  });
  if (error) return operacaoDatabaseError(error);
  return NextResponse.json({ snapshot: data }, {
    status: 201, headers: { "Cache-Control": "private, no-store" },
  });
}
