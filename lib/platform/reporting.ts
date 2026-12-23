import { requireOperacao } from "./operacao-server";
import { uuidValue } from "./admin-server";

type OperacaoOk = Extract<Awaited<ReturnType<typeof requireOperacao>>, { ok: true }>;
type ReportDb = OperacaoOk["db"];

export type ReportFilters = {
  produto?:string;
  inicio: string;
  fim: string;
  baseId: string | null;
  status: string | null;
  incluirSubstituidos: boolean;
};

export type ReportRow = {
  pedidoId: string;
  protocolo: string;
  cliente: string;
  cnpj: string;
  base: string;
  dataOperacional: string;
  origem: "plataforma" | "legado";
  dataEnvioLegado: string | null;
  dataAlvo: string | null;
  modoVolume: string | null;
  produto: string;
  unidade: string;
  solicitado: number;
  previsaoSaida: number | null;
  decidido: number | null;
  diferenca: number | null;
  status: string;
  enviadoEm: string;
  comunicacao: "nao_iniciada" | "sem_destinatario" | "pendente" | "enviada" | "falha";
  canalCliente: boolean;
  confirmacaoBase: boolean;
  substitui: string | null;
};

type RawOrder = {
  id: string; protocolo: string; cliente_id: string; base_id: string;
  data_operacional: string; status: string; dentro_prazo: boolean;
  enviado_em: string; pedido_substituido_id: string | null;
  programacao_id: string | null; modo_volume_aplicado: string | null;
  origem_sistema: "plataforma" | "legado"; data_envio_legado: string | null;
};
type RawItem = {
  pedido_id: string; produto_codigo: string; produto_nome: string;
  unidade: string; data_alvo?: string | null;
  volume_solicitado: number | string; previsao_saida?: number | string | null;
  previsao_venda_d1?: number | string | null; volume_confirmado: number | string | null;
};
type RawEvent = { id: number; pedido_id: string; tipo: string; criado_em: string };
type RawNotification = { evento_id: number; estado: string };
type RawCheckpoint = { pedido_id: string; etapa: string };

const MAX_ORDERS = 1000;
const DAY_MS = 86_400_000;
const statuses = new Set(["recebido", "em_analise", "confirmado", "recusado", "substituido"]);

export class ReportError extends Error {
  constructor(public readonly code: string, public readonly status: number, message: string) {
    super(message);
  }
}

function dateValue(value: string | null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(value) ? time : null;
}

function todayBrazil() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function parseReportFilters(input: URLSearchParams): ReportFilters {
  const today = todayBrazil();
  const inicio = input.get("inicio") || `${today.slice(0, 8)}01`;
  const fim = input.get("fim") || today;
  const start = dateValue(inicio);
  const end = dateValue(fim);
  const baseId = input.get("base") || null;
  const status = input.get("status") || null;
  const produto=input.get("produto")||"";
  if(produto && !["GAS_A","S10_A","S500_A"].includes(produto)) throw new ReportError("invalid",422,"Produto inválido.");
  const incluirSubstituidos = input.get("substituidos") === "1";
  if (start == null || end == null || start > end || end - start > 30 * DAY_MS ||
    (baseId != null && !uuidValue(baseId)) ||
    (status != null && !statuses.has(status)) ||
    (input.has("substituidos") && !["0", "1"].includes(input.get("substituidos") ?? ""))) {
    throw new ReportError("invalid", 422, "Escolha até 31 dias, base e situação válidos.");
  }
  return { produto, inicio, fim, baseId, status, incluirSubstituidos };
}

function numeric(value: number | string | null | undefined): number | null {
  if (value == null) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function sumMilli(values: Array<number | null>) {
  return values.reduce<number>((total, value) => total + Math.round((value ?? 0) * 1000), 0) / 1000;
}

async function batchRows<T>(ids: string[], fetch: (batch: string[]) => Promise<{ data: T[] | null; error: unknown }>) {
  const rows: T[] = [];
  for (let offset = 0; offset < ids.length; offset += 80) {
    const result = await fetch(ids.slice(offset, offset + 80));
    if (result.error) throw new ReportError("unavailable", 503, "Não foi possível carregar os dados do relatório.");
    rows.push(...(result.data ?? []));
  }
  return rows;
}

export async function loadReport(db: ReportDb, filters: ReportFilters) {
  const { data: bases, error: basesError } = await db.from("bases")
    .select("id,nome,ativo").order("nome");
  if (basesError) throw new ReportError("unavailable", 503, "Não foi possível consultar as bases.");
  if (filters.baseId && !(bases ?? []).some((base) => base.id === filters.baseId)) {
    throw new ReportError("forbidden", 403, "Base não autorizada.");
  }

  let query = db.from("pedidos").select(
    "id,protocolo,cliente_id,base_id,data_operacional,status,dentro_prazo,enviado_em,pedido_substituido_id,programacao_id,modo_volume_aplicado,origem_sistema,data_envio_legado,prod:pedido_itens(produto_codigo,volume_solicitado)",
    { count: "exact" },
  ).gte("data_operacional", filters.inicio).lte("data_operacional", filters.fim);
  if(filters.produto) query=query.eq("prod.produto_codigo",filters.produto).gt("prod.volume_solicitado",0).not("prod","is",null);
  if (filters.baseId) query = query.eq("base_id", filters.baseId);
  if (filters.status) query = query.eq("status", filters.status);
  if (!filters.incluirSubstituidos && filters.status !== "substituido") query = query.neq("status", "substituido");
  const { data, count, error } = await query.order("data_operacional", { ascending: false })
    .order("enviado_em", { ascending: false }).range(0, MAX_ORDERS - 1);
  if (error) throw new ReportError("unavailable", 503, "Não foi possível consultar os pedidos.");
  if ((count ?? 0) > MAX_ORDERS) {
    throw new ReportError("limit", 422, "Há mais de 1.000 pedidos. Reduza o período ou filtre por base.");
  }
  const orders = (data ?? []) as RawOrder[];
  const orderIds = orders.map((order) => order.id);
  const programmedIds = orders.filter((order) => order.programacao_id).map((order) => order.id);
  const legacyIds = orders.filter((order) => !order.programacao_id).map((order) => order.id);
  const clientIds = [...new Set(orders.map((order) => order.cliente_id))];
  const [programmed, legacy, events, checkpoints, clients] = await Promise.all([
    batchRows<RawItem>(programmedIds, async (batch) => {
      const result = await db.from("pedido_itens_programados")
        .select("pedido_id,produto_codigo,produto_nome,unidade,data_alvo,volume_solicitado,previsao_saida,volume_confirmado")
        .in("pedido_id", batch);
      return result as { data: RawItem[] | null; error: unknown };
    }),
    batchRows<RawItem>(legacyIds, async (batch) => {
      const result = await db.from("pedido_itens")
        .select("pedido_id,produto_codigo,produto_nome,unidade,volume_solicitado,previsao_venda_d1,volume_confirmado")
        .in("pedido_id", batch);
      return result as { data: RawItem[] | null; error: unknown };
    }),
    batchRows<RawEvent>(orderIds, async (batch) => {
      const result = await db.from("pedido_eventos").select("id,pedido_id,tipo,criado_em")
        .in("pedido_id", batch).in("tipo", ["pedido_confirmado", "pedido_recusado"]);
      return result as { data: RawEvent[] | null; error: unknown };
    }),
    batchRows<RawCheckpoint>(orderIds, async (batch) => {
      const result = await db.from("checkpoints_externos").select("pedido_id,etapa")
        .in("pedido_id", batch);
      return result as { data: RawCheckpoint[] | null; error: unknown };
    }),
    batchRows<{ id: string; razao_social: string; cnpj: string }>(clientIds, async (batch) => {
      const result = await db.from("clientes").select("id,razao_social,cnpj").in("id", batch);
      return result as { data: { id: string; razao_social: string; cnpj: string }[] | null; error: unknown };
    }),
  ]);
  const notifications = await batchRows<RawNotification>(events.map((event) => String(event.id)), async (batch) => {
    const result = await db.from("notificacoes_outbox").select("evento_id,estado")
      .in("evento_id", batch);
    return result as { data: RawNotification[] | null; error: unknown };
  });

  const clientMap = new Map(clients.map((client) => [client.id, client]));
  const baseMap = new Map((bases ?? []).map((base) => [base.id, base.nome]));
  const itemsByOrder = new Map<string, RawItem[]>();
  for (const item of [...programmed, ...legacy]) {
    if(filters.produto && (item.produto_codigo!==filters.produto || Number(item.volume_solicitado)<=0)) continue;
    const items = itemsByOrder.get(item.pedido_id) ?? [];
    items.push(item);
    itemsByOrder.set(item.pedido_id, items);
  }
  const eventsByOrder = new Map(events.map((event) => [event.pedido_id, event]));
  const notificationsByEvent = new Map<number, RawNotification[]>();
  for (const notification of notifications) {
    const list = notificationsByEvent.get(notification.evento_id) ?? [];
    list.push(notification);
    notificationsByEvent.set(notification.evento_id, list);
  }
  const checkpointKeys = new Set(checkpoints.map((checkpoint) => `${checkpoint.pedido_id}:${checkpoint.etapa}`));
  const rows: ReportRow[] = [];
  let adjustedOrders = 0;
  let failedCommunication = 0;
  let decidedOrders = 0;
  let elapsedDecisionMs = 0;
  let ordersWithoutItems = 0;
  for (const order of orders) {
    const client = clientMap.get(order.cliente_id);
    const event = eventsByOrder.get(order.id);
    const recipients = event ? notificationsByEvent.get(event.id) ?? [] : [];
    const comunicacao: ReportRow["comunicacao"] = !event ? "nao_iniciada"
      : recipients.length === 0 ? "sem_destinatario"
        : recipients.some((item) => item.estado === "falha") ? "falha"
          : recipients.every((item) => item.estado === "enviada") ? "enviada" : "pendente";
    if (comunicacao === "falha" || comunicacao === "sem_destinatario") failedCommunication++;
    if (event) {
      decidedOrders++;
      elapsedDecisionMs += Math.max(0, Date.parse(event.criado_em) - Date.parse(order.enviado_em));
    }
    const items = itemsByOrder.get(order.id) ?? [];
    if (items.length === 0) ordersWithoutItems++;
    if (items.some((item) => numeric(item.volume_confirmado) != null &&
      numeric(item.volume_confirmado) !== numeric(item.volume_solicitado))) adjustedOrders++;
    for (const item of items) {
      const solicitado = numeric(item.volume_solicitado) ?? 0;
      const decidido = numeric(item.volume_confirmado);
      rows.push({
        pedidoId: order.id, protocolo: order.protocolo,
        cliente: client?.razao_social ?? "Cliente indisponível",
        cnpj: client?.cnpj ?? "", base: baseMap.get(order.base_id) ?? "Base indisponível",
        dataOperacional: order.data_operacional,
        origem: order.origem_sistema,
        dataEnvioLegado: order.data_envio_legado,
        dataAlvo: item.data_alvo ?? null,
        modoVolume: order.modo_volume_aplicado,
        produto: item.produto_nome, unidade: item.unidade,
        solicitado, previsaoSaida: numeric(item.previsao_saida ?? item.previsao_venda_d1),
        decidido, diferenca: decidido == null ? null : Math.round((decidido - solicitado) * 1000) / 1000,
        status: order.status, enviadoEm: order.enviado_em, comunicacao,
        canalCliente: checkpointKeys.has(`${order.id}:canal_cliente`),
        confirmacaoBase: checkpointKeys.has(`${order.id}:confirmacao_base`),
        substitui: order.pedido_substituido_id,
      });
    }
  }
  return {
    filters,
    bases: (bases ?? []).map((base) => ({ id: base.id, nome: base.nome, ativo: base.ativo })),
    rows,
    summary: {
      pedidos: orders.length,
      pedidosLegado: orders.filter((order) => order.origem_sistema === "legado").length,
      itens: rows.length,
      volumeSolicitadoM3: sumMilli(rows.map((row) => row.solicitado)),
      volumeDecididoM3: sumMilli(rows.map((row) => row.decidido)),
      pedidosConfirmados: orders.filter((order) => order.status === "confirmado").length,
      pedidosAjustados: adjustedOrders,
      pedidosSemItens: ordersWithoutItems,
      comunicacoesComPendencia: failedCommunication,
      marcosCliente: new Set(checkpoints.filter((item) => item.etapa === "canal_cliente").map((item) => item.pedido_id)).size,
      marcosBase: new Set(checkpoints.filter((item) => item.etapa === "confirmacao_base").map((item) => item.pedido_id)).size,
      mediaHorasAteDecisao: decidedOrders ? Math.round(elapsedDecisionMs / decidedOrders / 3_600_000 * 10) / 10 : null,
    },
  };
}

export async function loadReportPage(db: ReportDb, filters: ReportFilters, page: number) {
  if (!Number.isSafeInteger(page) || page < 1 || page > 1000) {
    throw new ReportError("invalid", 422, "Página inválida.");
  }
  const report = await loadReport(db, filters);
  const pageSize = 50;
  return {
    filters,
    bases: report.bases,
    summary: report.summary,
    rows: report.rows.slice((page - 1) * pageSize, page * pageSize),
    page,
    pageSize,
    totalRows: report.rows.length,
    sugestao: "Indisponível: fórmula ainda não aprovada pela Enpulse.",
  };
}
