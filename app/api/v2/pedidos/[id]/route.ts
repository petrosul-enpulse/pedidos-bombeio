import { NextResponse } from "next/server";
import { PLATFORM_SCHEMA, platformConfigured } from "@/lib/platform/config";
import { validUuid } from "@/lib/platform/programmed-order";
import { createPlatformServerClient } from "@/lib/platform/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status: number) => NextResponse.json(body, {
  status, headers: { "Cache-Control": "private, no-store" },
});

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!platformConfigured()) return json({ codigo: "unavailable", mensagem: "Plataforma ainda não configurada." }, 503);
  const { id } = await params;
  if (!validUuid(id)) return json({ codigo: "not_found", mensagem: "Pedido não encontrado." }, 404);
  const supabase = await createPlatformServerClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return json({ codigo: "unauthorized", mensagem: "Entre novamente." }, 401);
  const db = supabase.schema(PLATFORM_SCHEMA);
  const { data: pedido, error } = await db.from("pedidos")
    .select("id,protocolo,cliente_id,base_id,programacao_id,data_operacional,modo_volume_aplicado,status,enviado_em,pedido_substituido_id,versao")
    .eq("id", id).not("programacao_id", "is", null).maybeSingle();
  if (error) return json({ codigo: "unavailable", mensagem: "Não foi possível consultar o pedido." }, 503);
  if (!pedido) return json({ codigo: "not_found", mensagem: "Pedido não encontrado." }, 404);
  const [itemsResult, datesResult] = await Promise.all([
    db.from("pedido_itens_programados")
      .select("id,produto_codigo,produto_nome,unidade,data_alvo,volume_solicitado,previsao_saida,justificativa_saida_extraordinaria,volume_confirmado,motivo_ajuste")
      .eq("pedido_id", id).order("data_alvo").order("produto_codigo"),
    db.from("programacao_datas").select("data_alvo,bombeios")
      .eq("programacao_id", pedido.programacao_id).order("data_alvo"),
  ]);
  if (itemsResult.error || datesResult.error) {
    return json({ codigo: "unavailable", mensagem: "Não foi possível consultar os itens do pedido." }, 503);
  }
  return json({ pedido: {
    id: pedido.id,
    protocolo: pedido.protocolo,
    clienteId: pedido.cliente_id,
    baseId: pedido.base_id,
    programacaoId: pedido.programacao_id,
    dataEnvio: pedido.data_operacional,
    modoVolume: pedido.modo_volume_aplicado,
    datasAlvo: (datesResult.data ?? []).map((date) => ({ dataAlvo: date.data_alvo, bombeios: date.bombeios })),
    status: pedido.status,
    enviadoEm: pedido.enviado_em,
    pedidoSubstituidoId: pedido.pedido_substituido_id,
    versao: pedido.versao,
    itens: (itemsResult.data ?? []).map((item) => ({
      id: item.id,
      produtoCodigo: item.produto_codigo,
      produtoNome: item.produto_nome,
      unidade: item.unidade,
      dataAlvo: item.data_alvo,
      volumeSolicitado: item.volume_solicitado,
      previsaoSaida: item.previsao_saida,
      justificativaSaidaExtraordinaria: item.justificativa_saida_extraordinaria,
      volumeConfirmado: item.volume_confirmado,
      motivoAjuste: item.motivo_ajuste,
    })),
  } }, 200);
}
