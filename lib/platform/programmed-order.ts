export type ProgrammedItemInput = {
  produto_codigo: string;
  data_alvo: string | null;
  volume_solicitado: string;
  previsao_saida: string | null;
  justificativa_saida_extraordinaria: string | null;
};

export type ProgrammedOrderInput = {
  programacao_id: string;
  cliente_id: string;
  itens: ProgrammedItemInput[];
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const date = /^\d{4}-\d{2}-\d{2}$/;
const volume = /^[0-9]{1,6}(?:\.[0-9]{1,3})?$/;

export function validUuid(value: unknown): value is string {
  return typeof value === "string" && uuid.test(value);
}

export function parseProgrammedOrder(value: unknown): ProgrammedOrderInput | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  if (!validUuid(body.programacao_id) || !validUuid(body.cliente_id) ||
    !Array.isArray(body.itens) || body.itens.length < 1 || body.itens.length > 30) return null;

  const seen = new Set<string>();
  const itens: ProgrammedItemInput[] = [];
  let total = 0;
  for (const raw of body.itens) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const item = raw as Record<string, unknown>;
    if (typeof item.produto_codigo !== "string" ||
      !/^[A-Z0-9_]{1,30}$/.test(item.produto_codigo)) return null;
    if (item.data_alvo !== null &&
      (typeof item.data_alvo !== "string" || !date.test(item.data_alvo))) return null;
    if (typeof item.volume_solicitado !== "string" ||
      !volume.test(item.volume_solicitado)) return null;
    if (item.previsao_saida !== null &&
      (typeof item.previsao_saida !== "string" || !volume.test(item.previsao_saida))) return null;
    if (item.justificativa_saida_extraordinaria !== undefined &&
      item.justificativa_saida_extraordinaria !== null &&
      typeof item.justificativa_saida_extraordinaria !== "string") return null;
    const justification = typeof item.justificativa_saida_extraordinaria === "string"
      ? item.justificativa_saida_extraordinaria.trim() : null;
    if (justification && justification.length > 500) return null;
    const key = `${item.produto_codigo}|${item.data_alvo ?? "PERIODO"}`;
    if (seen.has(key)) return null;
    seen.add(key);
    total += Number(item.volume_solicitado);
    itens.push({
      produto_codigo: item.produto_codigo,
      data_alvo: item.data_alvo,
      volume_solicitado: item.volume_solicitado,
      previsao_saida: item.previsao_saida,
      justificativa_saida_extraordinaria: justification,
    });
  }
  if (total <= 0) return null;
  return {
    programacao_id: body.programacao_id,
    cliente_id: body.cliente_id,
    itens,
  };
}

export function mapProgrammedOrder(value: Record<string, unknown>) {
  return {
    id: value.id,
    protocolo: value.protocolo,
    programacaoId: value.programacao_id,
    dataEnvio: value.data_operacional,
    enviadoEm: value.enviado_em,
    status: value.status,
    modoVolume: value.modo_volume ?? value.modo_volume_aplicado,
    datasAlvo: value.datas_alvo ?? null,
  };
}

export function programmedOrderError(error: { code?: string; message?: string }) {
  const status = error.code === "42501" ? 403
    : error.code === "23505" || error.code === "40001" ? 409
      : ["22023", "22008", "22P02"].includes(error.code ?? "") ? 422 : 503;
  const mensagem = status === 503 ? "Não foi possível registrar o pedido agora. Tente novamente."
    : status === 403 ? "Seu acesso não permite esta solicitação."
      : error.message ?? "Confira os dados do pedido.";
  return { status, body: { codigo: status === 503 ? "unavailable" : "rejected", mensagem } };
}
