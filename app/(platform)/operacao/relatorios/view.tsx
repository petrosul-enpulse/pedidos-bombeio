"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

type Filters = { produto:string; inicio: string; fim: string; base: string; status: string; substituidos: boolean };
type Base = { id: string; nome: string; ativo: boolean };
type Row = {
  pedidoId: string; protocolo: string; cliente: string; base: string;
  dataOperacional: string; origem: "plataforma" | "legado";
  dataEnvioLegado: string | null; dataAlvo: string | null; modoVolume: string | null;
  produto: string; unidade: string; solicitado: number; previsaoSaida: number | null;
  decidido: number | null; diferenca: number | null; status: string;
  comunicacao: string; canalCliente: boolean; confirmacaoBase: boolean;
};
type Summary = {
  pedidos: number; pedidosLegado: number; itens: number;
  volumeSolicitadoM3: number; volumeDecididoM3: number;
  pedidosConfirmados: number; pedidosAjustados: number; comunicacoesComPendencia: number;
  pedidosSemItens: number; marcosCliente: number; marcosBase: number;
  mediaHorasAteDecisao: number | null;
};
export type Report = {
  filters: { produto?:string; inicio: string; fim: string; baseId: string | null; status: string | null; incluirSubstituidos: boolean };
  bases: Base[]; summary: Summary; rows: Row[]; page: number; pageSize: number; totalRows: number;
  sugestao: string;
};

const volume = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const number = new Intl.NumberFormat("pt-BR");
const statusLabel: Record<string, string> = {
  recebido: "Recebido", em_analise: "Em análise", confirmado: "Confirmado",
  recusado: "Recusado", substituido: "Substituído",
};
const communicationLabel: Record<string, string> = {
  nao_iniciada: "Não iniciada", sem_destinatario: "Sem destinatário",
  pendente: "Pendente", enviada: "Enviada", falha: "Falha",
};

function query(filters: Filters, page: number) {
  const params = new URLSearchParams();
  if (filters.inicio) params.set("inicio", filters.inicio);
  if (filters.fim) params.set("fim", filters.fim);
  if (filters.base) params.set("base", filters.base);
  if (filters.status) params.set("status", filters.status);
  if(filters.produto) params.set("produto",filters.produto);
  if (filters.substituidos) params.set("substituidos", "1");
  params.set("pagina", String(page));
  return params;
}

export function RelatoriosView({ initial, initialReport }: { initial: Filters; initialReport: Report }) {
  const [draft, setDraft] = useState(initial);
  const [applied, setApplied] = useState(initial);
  const [page, setPage] = useState(initialReport.page);
  const [report, setReport] = useState<Report | null>(initialReport);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const currentRequest = useRef<AbortController | null>(null);

  const load = useCallback(async (filters: Filters, currentPage: number) => {
    currentRequest.current?.abort();
    const controller = new AbortController();
    currentRequest.current = controller;
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/v2/operacao/relatorios?${query(filters, currentPage)}`, {
        cache: "no-store", signal: controller.signal,
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.mensagem ?? "Não foi possível consultar o relatório.");
      if (!controller.signal.aborted) setReport(body as Report);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Não foi possível consultar o relatório.");
    } finally {
      if (currentRequest.current === controller) { currentRequest.current = null; setLoading(false); }
    }
  }, []);

  useEffect(() => () => currentRequest.current?.abort(), []);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setApplied(draft);
    setPage(1);
    window.history.replaceState(null, "", `/operacao/relatorios?${query(draft, 1)}`);
    void load(draft, 1);
  }

  function changePage(next: number) {
    setPage(next);
    window.history.replaceState(null, "", `/operacao/relatorios?${query(applied, next)}`);
    void load(applied, next);
  }

  async function exportCsv() {
    if (!report) return;
    setExporting(true);
    setError("");
    try {
      const response = await fetch("/api/v2/operacao/relatorios/exportar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inicio: report.filters.inicio,
          fim: report.filters.fim,
          produto:report.filters.produto, base: report.filters.baseId, status: report.filters.status,
          incluirSubstituidos: report.filters.incluirSubstituidos,
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.mensagem ?? "Não foi possível exportar o CSV.");
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `enpulse-relatorio-${report.filters.inicio}-${report.filters.fim}.csv`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível exportar o CSV.");
    } finally {
      setExporting(false);
    }
  }

  const pages = report ? Math.max(1, Math.ceil(report.totalRows / report.pageSize)) : 1;
  return <main className="platform-content report-page">
    <div className="platform-page-heading"><div>
      <span className="platform-kicker">Operação Enpulse · inteligência operacional</span>
      <h1>Relatórios de bombeio</h1>
      <p>Volumes, decisões e comunicação com a origem de cada número preservada. O período considera a data operacional do pedido. Para o histórico legado, vale a data de envio registrada na origem.</p>
    </div><Link href="/operacao" className="platform-button platform-button-secondary">Voltar à fila</Link></div>

    <form className="platform-card report-filters" onSubmit={apply}>
      <div className="platform-field"><label htmlFor="report-inicio">De</label><input id="report-inicio" type="date" value={draft.inicio} onChange={(event) => setDraft({ ...draft, inicio: event.target.value })} /></div>
      <div className="platform-field"><label htmlFor="report-fim">Até</label><input id="report-fim" type="date" value={draft.fim} onChange={(event) => setDraft({ ...draft, fim: event.target.value })} /></div>
      <div className="platform-field"><label htmlFor="report-base">Base</label><select id="report-base" value={draft.base} onChange={(event) => setDraft({ ...draft, base: event.target.value })}><option value="">Todas autorizadas</option>{report?.bases.map((base) => <option key={base.id} value={base.id}>{base.nome}{base.ativo ? "" : " · inativa"}</option>)}</select></div>
      <div className="platform-field"><label htmlFor="report-produto">Produto com volume solicitado</label><select id="report-produto" value={draft.produto} onChange={e=>setDraft({...draft,produto:e.target.value})}><option value="">Todos os produtos</option><option value="GAS_A">Gasolina A</option><option value="S10_A">Diesel S10 A</option><option value="S500_A">Diesel S500 A</option></select></div>
      <div className="platform-field"><label htmlFor="report-status">Situação</label><select id="report-status" value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value })}><option value="">Todas</option>{Object.entries(statusLabel).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
      <label className="report-check"><input type="checkbox" checked={draft.substituidos} onChange={(event) => setDraft({ ...draft, substituidos: event.target.checked })} /> Incluir versões substituídas</label>
      <button className="platform-button" type="submit" disabled={loading}>Aplicar filtros</button>
    </form>
    <p className="report-help">Período máximo de 31 dias. Se houver mais de 1.000 pedidos, refine os filtros.</p>
    {error && <div className="platform-error" role="alert">{error} <button type="button" className="platform-link-button" onClick={() => void load(applied, page)}>Tentar novamente</button></div>}
    {error && report && <p className="report-stale-label">Os números abaixo são do último resultado válido ({report.filters.inicio} a {report.filters.fim}); os filtros solicitados não foram aplicados.</p>}
    {loading && <div className="report-refreshing" role="status" aria-live="polite">Atualizando o relatório…</div>}
    {report && <div aria-busy={loading} className={loading ? "report-stale" : undefined}>
      <section className="report-kpis" aria-label="Resumo do período">
        <div className="platform-card"><span>Pedidos</span><strong>{number.format(report.summary.pedidos)}</strong><small>{report.summary.pedidosConfirmados} confirmado(s)</small></div>
        <div className="platform-card"><span>Solicitado</span><strong>{volume.format(report.summary.volumeSolicitadoM3)}</strong><small>m³ no período</small></div>
        <div className="platform-card"><span>Decidido</span><strong>{volume.format(report.summary.volumeDecididoM3)}</strong><small>m³ confirmados</small></div>
        <div className="platform-card"><span>Ajustes</span><strong>{number.format(report.summary.pedidosAjustados)}</strong><small>pedidos com divergência</small></div>
      </section>
      <section className="platform-card report-exceptions" aria-label="Acompanhamento da comunicação">
        <div><strong>{report.summary.comunicacoesComPendencia}</strong><span>comunicações com falha ou sem destinatário</span></div>
        <div><strong>{report.summary.marcosCliente}</strong><span>ações do cliente registradas manualmente</span></div>
        <div><strong>{report.summary.marcosBase}</strong><span>confirmações da base registradas manualmente</span></div>
        <div><strong>{report.summary.mediaHorasAteDecisao == null ? "—" : `${report.summary.mediaHorasAteDecisao} h`}</strong><span>média até a decisão</span></div>
      </section>
      <div className="report-method"><strong>Sugestão de volume indisponível.</strong> A fórmula ainda não foi aprovada. Os totais “solicitado” e “decidido” não incluem uma recomendação automática. O frescor dos dados de estoque é avaliado na bancada de análise, não neste relatório.</div>
      {report.summary.pedidosSemItens > 0 && <div className="platform-error" role="alert">{report.summary.pedidosSemItens} pedido(s) sem itens visíveis. Os totais de volume não incluem esses pedidos; confira o cadastro e a permissão antes de usar esta exportação.</div>}
      {report.summary.pedidosLegado > 0 && <div className="report-method"><strong>{report.summary.pedidosLegado} pedido(s) do legado.</strong> A data exibida é a data de envio informada pelo sistema antigo. A data alvo do bombeio não foi registrada nessa origem.</div>}
      <section className="platform-section" aria-labelledby="report-results">
        <div className="platform-section-title"><div><h2 id="report-results">Pedidos e itens</h2><p>{number.format(report.totalRows)} linha(s) · {number.format(report.summary.pedidos)} pedido(s)</p></div><button type="button" className="platform-button platform-button-secondary" disabled={exporting || loading || report.summary.pedidosSemItens > 0} onClick={() => void exportCsv()}>{exporting ? "Preparando CSV..." : "Exportar CSV auditado"}</button></div>
        {report.rows.length ? <div className="platform-table-wrap"><table className="platform-table report-table">
          <thead><tr><th>Pedido</th><th>Cliente / base</th><th>Alvo</th><th>Produto</th><th className="report-number">Solicitado</th><th className="report-number">Decidido</th><th>Comunicação</th><th>Marcos</th></tr></thead>
          <tbody>{report.rows.map((row, index) => <tr key={`${row.pedidoId}-${row.produto}-${row.dataAlvo ?? "periodo"}-${index}`}>
            <td><Link href={`/operacao/pedidos/${row.pedidoId}`}>{row.protocolo}</Link><small>{row.origem === "legado" ? `Envio legado ${row.dataEnvioLegado ?? "indisponível"}` : `Data operacional ${row.dataOperacional}`} · {statusLabel[row.status] ?? row.status}</small></td>
            <td><strong>{row.cliente}</strong><small>{row.base}</small></td>
            <td>{row.dataAlvo ?? (row.modoVolume === "total_periodo" ? "Período" : "—")}</td>
            <td>{row.produto}</td>
            <td className="report-number">{volume.format(row.solicitado)} <small>{row.unidade}</small></td>
            <td className="report-number">{row.decidido == null ? "—" : volume.format(row.decidido)} <small>{row.decidido == null ? "" : row.unidade}</small></td>
            <td><span className={`report-comm report-comm-${row.comunicacao}`}>{communicationLabel[row.comunicacao] ?? row.comunicacao}</span></td>
            <td><small>{row.status === "confirmado" ? <>{row.canalCliente ? "Canal registrado" : "Canal sem registro"}<br />{row.confirmacaoBase ? "Base registrada" : "Base sem registro"}</> : "Após confirmação"}</small></td>
          </tr>)}</tbody>
        </table></div> : <div className="platform-card report-empty">Nenhum pedido corresponde aos filtros. Ajuste o período, a base ou a situação.</div>}
        {pages > 1 && <nav className="platform-pagination" aria-label="Páginas do relatório"><button type="button" disabled={report.page <= 1 || loading} onClick={() => changePage(report.page - 1)}>← Anterior</button><span>Página {report.page} de {pages}</span><button type="button" disabled={report.page >= pages || loading} onClick={() => changePage(report.page + 1)}>Próxima →</button></nav>}
      </section>
    </div>}
  </main>;
}
