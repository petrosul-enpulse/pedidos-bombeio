"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type Item = {
  id: string;
  produtoCodigo: string;
  produtoNome: string;
  dataAlvo: string | null;
  solicitado: string;
  previsaoSaida: string | null;
  unidade: string;
};

export function OperacaoProgramadaActions({ pedidoId, versao, status, papel, itens, modo }: {
  pedidoId: string;
  versao: number;
  status: string;
  papel: string;
  itens: Item[];
  modo: string;
}) {
  const router = useRouter();
  const [volumes, setVolumes] = useState<Record<string, string>>(
    () => Object.fromEntries(itens.map((item) => [item.id, item.solicitado])));
  const [motivo, setMotivo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [resultado, setResultado] = useState<string | null>(null);
  const podeAssumir = ["operador", "gestor", "administrador"].includes(papel) && status === "recebido";
  const podeDecidir = ["gestor", "administrador"].includes(papel) && status === "em_analise";
  if (resultado) return <section className="platform-section platform-card" role="status"><strong>{resultado}</strong><p>Atualizando o detalhe e o histórico...</p><button type="button" className="platform-button platform-button-secondary" onClick={() => router.refresh()}>Conferir atualização</button></section>;
  if (!podeAssumir && !podeDecidir) return null;
  const ajustado = itens.some((item) => volumes[item.id] !== item.solicitado);

  async function executar(acao: "assumir" | "confirmar" | "recusar") {
    if (acao === "confirmar" && ajustado && !motivo.trim()) {
      setErro("Explique o ajuste para que o cliente possa compreender a decisão.");
      return;
    }
    if (acao === "confirmar" && !window.confirm("Confirmar os volumes decididos? A devolutiva ficará disponível ao cliente.")) return;
    if (acao === "recusar" && !window.confirm("Recusar este pedido e registrar o motivo ao cliente?")) return;
    setOcupado(true);
    setErro("");
    try {
      const url = acao === "confirmar"
        ? `/api/v2/operacao/pedidos/${encodeURIComponent(pedidoId)}/decisao`
        : `/api/v1/pedidos/${encodeURIComponent(pedidoId)}/${acao}`;
      const body = acao === "confirmar"
        ? { versao, motivo: motivo.trim() || null, itens: itens.map((item) => ({
          id: item.id, volume_confirmado: volumes[item.id],
        })) }
        : { versao, ...(acao === "recusar" ? { motivo: motivo.trim() } : {}) };
      const response = await fetch(url, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body), cache: "no-store",
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.mensagem ?? "Não foi possível registrar a ação.");
      if (!result?.pedido?.status) throw new Error("O banco não confirmou a situação do pedido. Confira a atualização antes de agir novamente.");
      setResultado(`Pedido ${String(result.pedido.status).replaceAll("_", " ")}. Decisão registrada pelo banco.`);
      router.refresh();
    } catch (cause) {
      setErro(cause instanceof Error ? cause.message : "Não foi possível registrar a ação.");
    } finally {
      setOcupado(false);
    }
  }

  return <section className="platform-section platform-card" aria-labelledby="decisao-programada">
    <span className="platform-kicker">Decisão humana</span>
    <h2 id="decisao-programada">{podeAssumir ? "Iniciar análise" : "Decidir volumes por programação"}</h2>
    {podeAssumir ? <p>Assumir registra a análise no histórico. Nenhum volume é confirmado automaticamente.</p> : <>
      <p>Compare cada data e produto. A sugestão automática permanece indisponível até a fórmula ser aprovada pela Enpulse.</p>
      <div className="platform-table-wrap"><table className="platform-table">
        <thead><tr><th>Data alvo</th><th>Produto</th><th>Solicitado</th><th>Previsão de saída</th><th>Decidido</th></tr></thead>
        <tbody>{itens.map((item) => <tr key={item.id}>
          <td>{item.dataAlvo ?? (modo === "total_periodo" ? "Total do período" : "—")}</td>
          <td><strong>{item.produtoNome}</strong></td>
          <td>{item.solicitado} {item.unidade}</td>
          <td>{item.previsaoSaida == null ? "Não informada" : `${item.previsaoSaida} ${item.unidade}`}</td>
          <td><label className="platform-kicker" htmlFor={`decidido-${item.id}`}>Volume em {item.unidade}</label>
            <input id={`decidido-${item.id}`} type="number" min="0" max="999999.999" step="0.001"
              value={volumes[item.id]} onChange={(event) => setVolumes((current) => ({ ...current, [item.id]: event.target.value }))} /></td>
        </tr>)}</tbody>
      </table></div>
      <div className="platform-field" style={{ marginTop: 18 }}>
        <label htmlFor="motivo-programado">Motivo comunicável ao cliente {ajustado ? "(obrigatório para ajuste)" : "(obrigatório para recusa)"}</label>
        <textarea id="motivo-programado" rows={3} maxLength={1000} value={motivo}
          onChange={(event) => setMotivo(event.target.value)} />
        {!ajustado && <small>Na confirmação sem ajuste, o motivo não é publicado. Para recusar, informe o motivo acima.</small>}
      </div>
    </>}
    {erro && <p className="platform-error" role="alert">{erro}</p>}
    <div className="platform-form-actions" style={{ gap: 10 }}>
      {podeAssumir ? <button className="platform-button" type="button" disabled={ocupado}
        onClick={() => void executar("assumir")}>Assumir pedido</button> : <>
        <button className="platform-button platform-button-secondary" type="button"
          disabled={ocupado || !motivo.trim()} onClick={() => void executar("recusar")}>Recusar pedido</button>
        <button className="platform-button" type="button" disabled={ocupado || (ajustado && !motivo.trim())}
          onClick={() => void executar("confirmar")}>Confirmar volumes</button>
      </>}
    </div>
  </section>;
}
