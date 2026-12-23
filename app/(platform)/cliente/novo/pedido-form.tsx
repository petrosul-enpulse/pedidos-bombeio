"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { consultarProgramacao, dataCurta, horarioLegivel, type ProgramacaoAtual } from "@/lib/platform/programacao-view";
import { usePedidoDrafts, type DraftValues } from "../pedido-draft-context";

type Cliente = { id: string; razao_social: string; cnpj: string };
type Base = { id: string; nome: string; codigo: string };
type Permissao = { cliente_id: string; base_id: string };
type Produto = { codigo: string; nome: string; unidade: string };
export type ValoresIniciais = DraftValues;
type Item = {
  produto_codigo: string;
  data_alvo: string | null;
  volume_solicitado: string;
  previsao_saida: string | null;
  justificativa_saida_extraordinaria: string | null;
};
type Recibo = { id: string; protocolo: string; enviadoEm?: string; enviado_em?: string };

const keyFor = (codigo: string, dataAlvo: string | null) => `${codigo}|${dataAlvo ?? "periodo"}`;
const decimal = (value: string) => value.trim().replace(",", ".");
const decimalValido = (value: string) => /^(?:0|[1-9][0-9]{0,5})(?:\.[0-9]{1,3})?$/.test(decimal(value));

export function PedidoForm({ clientes, bases, permissoes, produtos, baseEscolhida,
  anteriorId, anteriorProtocolo, anteriorProgramacaoId, valoresIniciais = {}, initialProgramacao }: {
  clientes: Cliente[]; bases: Base[]; permissoes: Permissao[]; produtos: Produto[];
  baseEscolhida?: string; anteriorId?: string; anteriorProtocolo?: string;
  anteriorProgramacaoId?: string | null; valoresIniciais?: ValoresIniciais; initialProgramacao: ProgramacaoAtual | null;
}) {
  const [clienteId, setClienteId] = useState(clientes.length === 1 ? clientes[0].id : "");
  const drafts = usePedidoDrafts();
  const basesPermitidas = bases.filter((base) => permissoes.some((item) => item.cliente_id === clienteId && item.base_id === base.id));
  const [baseId, setBaseId] = useState(() => {
    const ids = permissoes.filter((item) => item.cliente_id === clientes[0]?.id).map((item) => item.base_id);
    return baseEscolhida && ids.includes(baseEscolhida) ? baseEscolhida : bases.find((base) => ids.includes(base.id))?.id ?? "";
  });
  const [programacao, setProgramacao] = useState<ProgramacaoAtual | null>(initialProgramacao);
  const [refreshCounter, setRefreshCounter] = useState(0);
  const [carregando, setCarregando] = useState(false);
  const [erroProgramacao, setErroProgramacao] = useState("");
  const draftKey = (client: string, base: string, cycle: string | null | undefined) => `${client}|${base}|${cycle ?? "sem-ciclo"}|${anteriorId ?? "novo"}`;
  const [valores, setValores] = useState<ValoresIniciais>(() => drafts.get(draftKey(clientes.length === 1 ? clientes[0].id : "", baseId, initialProgramacao?.id)) ?? valoresIniciais);
  const [etapa, setEtapa] = useState<"form" | "revisao" | "sucesso">("form");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [recibo, setRecibo] = useState<Recibo | null>(null);
  const tentativa = useRef<string | null>(null);
  const ultimaProgramacao = useRef<string | null>(initialProgramacao?.id ?? null);
  const programacaoAnterior = useRef<ProgramacaoAtual | null>(initialProgramacao);
  const firstLoad = useRef({ baseId, skip: true });

  useEffect(() => {
    if (!baseId) return;
    if (firstLoad.current.skip && firstLoad.current.baseId === baseId) { firstLoad.current.skip = false; return; }
    const controller = new AbortController();
    setCarregando(true);
    setErroProgramacao("");
    consultarProgramacao(baseId, controller.signal).then((atual) => {
      if (controller.signal.aborted) return;
      if (atual?.id !== ultimaProgramacao.current) {
        const anterior = programacaoAnterior.current;
        const rascunhoAnterior = anterior?.baseId === baseId && anterior.origem === "automatica" && atual?.origem === "automatica"
          ? drafts.get(draftKey(clienteId, baseId, anterior.id)) : null;
        const novaData = atual?.dataOperacional ?? atual?.dataEnvio;
        const rascunhoTransportado = rascunhoAnterior && novaData
          ? Object.fromEntries(Object.entries(rascunhoAnterior).map(([chave, campos]) => [
            `${chave.split("|")[0]}|${novaData}`, campos,
          ])) as ValoresIniciais : null;
        const proximo = drafts.get(draftKey(clienteId, baseId, atual?.id))
          ?? (anteriorProgramacaoId && atual?.id === anteriorProgramacaoId ? valoresIniciais : rascunhoTransportado ?? {});
        setValores(proximo);
        if (rascunhoTransportado && atual?.id) drafts.set(draftKey(clienteId, baseId, atual.id), proximo);
        setEtapa("form");
        tentativa.current = null;
        ultimaProgramacao.current = atual?.id ?? null;
      }
      programacaoAnterior.current = atual;
      setProgramacao(atual);
    }).catch((cause: unknown) => {
      if (controller.signal.aborted) return;
      setErroProgramacao(cause instanceof Error ? cause.message : "Não foi possível consultar a programação.");
      setProgramacao(null);
    }).finally(() => { if (!controller.signal.aborted) setCarregando(false); });
    return () => controller.abort();
  }, [baseId, clienteId, anteriorProgramacaoId, valoresIniciais, drafts, refreshCounter]);

  useEffect(() => {
    if (!programacao) return;
    const transition = programacao.situacao === "agendada" ? programacao.abreEm
      : programacao.situacao === "aberta" ? programacao.fechaEm : programacao.proximaAbertura;
    if (!transition) return;
    const delay = Math.max(1000, Math.min(60_000, new Date(transition).getTime() - Date.now() + 500));
    const timer = window.setTimeout(() => setRefreshCounter((value) => value + 1), delay);
    return () => window.clearTimeout(timer);
  }, [programacao]);

  function alterar(codigo: string, dataAlvo: string | null, campo: keyof DraftValues[string], value: string) {
    tentativa.current = null;
    const key = keyFor(codigo, dataAlvo);
    setValores((current) => {
      const next = { ...current, [key]: {
      solicitado: current[key]?.solicitado ?? "",
      previsao: current[key]?.previsao ?? "",
      justificativa: current[key]?.justificativa ?? "",
      [campo]: value,
      } };
      drafts.set(draftKey(clienteId, baseId, programacao?.id), next);
      return next;
    });
  }

  const datas: (string | null)[] = !programacao ? [] : programacao.modoVolume === "por_data"
    ? programacao.datas.map((item) => item.dataAlvo) : [null];
  const registros = datas.flatMap((dataAlvo) => produtos.map((produto) => ({
    dataAlvo, produto, valor: valores[keyFor(produto.codigo, dataAlvo)] ?? { solicitado: "", previsao: "", justificativa: "" },
  })));
  const janelaAberta = programacao?.situacao === "aberta" && (!anteriorId || programacao.id === anteriorProgramacaoId);

  function montarItens(): Item[] | null {
    if (!programacao || !janelaAberta || !clienteId || !baseId) {
      setErro("A janela não está aberta para esta data. Consulte o próximo horário de envio.");
      return null;
    }
    if (registros.length === 0 || registros.some(({ valor }) => !valor.solicitado.trim() || !decimalValido(valor.solicitado)
      || !decimalValido(valor.previsao))) {
      setErro("Preencha o volume solicitado de cada produto, usando 0 quando não houver pedido. Informe também a previsão de saída, inclusive quando for zero.");
      return null;
    }
    if (!registros.some(({ valor }) => Number(decimal(valor.solicitado)) > 0)) {
      setErro("Informe ao menos um volume solicitado maior que zero.");
      return null;
    }
    return registros.map(({ dataAlvo, produto, valor }) => ({
      produto_codigo: produto.codigo,
      data_alvo: dataAlvo,
      volume_solicitado: decimal(valor.solicitado),
      previsao_saida: valor.previsao.trim() ? decimal(valor.previsao) : null,
      justificativa_saida_extraordinaria: valor.justificativa.trim() || null,
    }));
  }

  function revisar(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErro("");
    if (!montarItens()) return;
    setEtapa("revisao");
  }

  async function enviar() {
    const itens = montarItens();
    if (!itens || !programacao) { setEtapa("form"); return; }
    setEnviando(true);
    setErro("");
    tentativa.current ??= crypto.randomUUID();
    try {
      const response = await fetch(anteriorId ? `/api/v2/pedidos/${encodeURIComponent(anteriorId)}/reenvios` : "/api/v2/pedidos", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": tentativa.current },
        body: JSON.stringify({ programacao_id: programacao.id, cliente_id: clienteId, itens }),
      });
      const body: unknown = await response.json().catch(() => null);
      const result = body && typeof body === "object" ? body as { pedido?: Recibo; mensagem?: string } : null;
      if (!response.ok || !result?.pedido?.id) throw new Error(result?.mensagem ?? "Não foi possível enviar o pedido.");
      setRecibo(result.pedido);
      setEtapa("sucesso");
      drafts.clear(draftKey(clienteId, baseId, programacao.id));
      tentativa.current = null;
    } catch (cause) {
      setErro(cause instanceof Error ? cause.message : "Não foi possível enviar. Tente novamente.");
    } finally { setEnviando(false); }
  }

  const cliente = clientes.find((item) => item.id === clienteId);
  const base = bases.find((item) => item.id === baseId);

  if (etapa === "sucesso" && recibo) return <section className="platform-card" aria-live="polite">
    <span className="platform-kicker">Pedido recebido</span>
    <strong className="pedido-success-protocol">{recibo.protocolo}</strong>
    <p>Protocolo registrado em {horarioLegivel(recibo.enviadoEm ?? recibo.enviado_em, programacao?.fuso)}. Acompanhe a análise e a devolutiva no histórico.</p>
    <Link className="platform-button" href={`/cliente/pedidos/${encodeURIComponent(recibo.id)}`}>Acompanhar pedido</Link>
  </section>;

  return <section className="platform-card">
    {anteriorProtocolo && <p className="platform-helper">Reenvio do protocolo <strong>{anteriorProtocolo}</strong>. Uma nova versão preservará o pedido anterior.</p>}
    <div className="platform-form-grid">
      <div className="platform-field"><label htmlFor="pedido-cliente">Distribuidora</label><select id="pedido-cliente" value={clienteId} required disabled={Boolean(anteriorId)} onChange={(event) => {
        const next = event.target.value;
        const nextBase = bases.find((item) => permissoes.some((permissao) => permissao.cliente_id === next && permissao.base_id === item.id))?.id ?? "";
        setClienteId(next);
        setBaseId(nextBase);
        setValores({}); ultimaProgramacao.current = null;
        setProgramacao(null); setEtapa("form"); tentativa.current = null;
      }}>{clientes.length > 1 && <option value="">Selecione a empresa representada</option>}{clientes.map((item) => <option key={item.id} value={item.id}>{item.razao_social} · {item.cnpj}</option>)}</select></div>
      <div className="platform-field"><label htmlFor="pedido-base">Base</label><select id="pedido-base" value={baseId} required disabled={Boolean(anteriorId)} onChange={(event) => {
        setBaseId(event.target.value); setValores({}); ultimaProgramacao.current = null;
        setProgramacao(null); setEtapa("form"); tentativa.current = null;
      }}>{basesPermitidas.map((item) => <option key={item.id} value={item.id}>{item.nome}</option>)}</select></div>
    </div>

    <div className={`pedido-programacao-banner ${!janelaAberta ? "pedido-programacao-banner-closed" : ""}`} role="status">
      {carregando ? <strong>Consultando a janela oficial…</strong> : erroProgramacao ? <strong>{erroProgramacao}</strong>
        : !programacao ? <strong>Janela de envio indisponível para esta base.</strong> : <>
          <strong>{janelaAberta ? "Janela aberta para pedidos" : programacao.situacao === "agendada" ? "A janela ainda não abriu" : "Janela encerrada. Para atrasos excepcionais, contate a operação pelo WhatsApp."}</strong>
          <p>{base?.nome} · Pedido para {dataCurta(programacao.dataOperacional ?? programacao.dataEnvio)} · Abre {horarioLegivel(programacao.abreEm, programacao.fuso)} · Fecha {horarioLegivel(programacao.fechaEm, programacao.fuso)} ({programacao.fuso}).</p>
        </>}
    </div>
    {programacao && <p className="platform-helper" style={{ marginTop: 14 }}><strong>Data operacional:</strong> {dataCurta(programacao.dataOperacional ?? programacao.dataEnvio)}. Após o fechamento, o pedido deste dia não pode mais ser enviado.</p>}

    {etapa === "form" ? <form onSubmit={revisar}>
      {datas.map((dataAlvo) => <div className="pedido-matrix" key={dataAlvo ?? "periodo"}>
        <div className="pedido-matrix-heading"><h3>{dataAlvo ? dataCurta(dataAlvo) : "Total do período"}</h3><p>{dataAlvo ? "Informe os volumes desta data." : "Um volume por produto para todas as datas atendidas."}</p></div>
        {produtos.map((produto) => {
          const key = keyFor(produto.codigo, dataAlvo);
          const valor = valores[key] ?? { solicitado: "", previsao: "", justificativa: "" };
          return <div className="platform-order-row" key={key}>
            <div><strong>{produto.nome}</strong><small>{produto.unidade}</small></div>
            <div className="platform-field"><label htmlFor={`${key}-solicitado`}>Bombeio solicitado</label><input id={`${key}-solicitado`} type="number" min="0" max="999999.999" step="0.001" inputMode="decimal" required value={valor.solicitado} onChange={(event) => alterar(produto.codigo, dataAlvo, "solicitado", event.target.value)} /><small>Use 0 quando não houver pedido.</small></div>
            <div className="platform-field"><label htmlFor={`${key}-previsao`}>Previsão de saída</label><input id={`${key}-previsao`} type="number" min="0" max="999999.999" step="0.001" inputMode="decimal" required value={valor.previsao} onChange={(event) => alterar(produto.codigo, dataAlvo, "previsao", event.target.value)} /><small>Informe 0 quando não houver saída prevista.</small></div>
            <div className="platform-field pedido-extra-note"><label htmlFor={`${key}-justificativa`}>Justificativa de saída extraordinária (opcional)</label><input id={`${key}-justificativa`} maxLength={500} value={valor.justificativa} onChange={(event) => alterar(produto.codigo, dataAlvo, "justificativa", event.target.value)} placeholder="Informe apenas se houver uma saída fora do padrão" /></div>
          </div>;
        })}
      </div>)}
      {erro && <p className="platform-error" role="alert">{erro}</p>}
      <div className="platform-form-actions"><button className="platform-button" type="submit" disabled={!janelaAberta || carregando}>Revisar pedido</button></div>
    </form> : <div>
      <span className="platform-kicker">Revisão antes do envio</span><h2>Confirme os volumes</h2>
      <p><strong>Distribuidora:</strong> {cliente?.razao_social} · {cliente?.cnpj}<br /><strong>Base:</strong> {base?.nome}<br /><strong>Prazo:</strong> {horarioLegivel(programacao?.fechaEm, programacao?.fuso)}</p>
      <div className="pedido-review-grid">{registros.map(({ dataAlvo, produto, valor }) => <div className="pedido-review-item" key={keyFor(produto.codigo, dataAlvo)}>
        <span><strong>{produto.nome}</strong><small>{dataAlvo ? dataCurta(dataAlvo) : "Total do período"}</small></span>
        <span>Solicitado <strong>{decimal(valor.solicitado)} {produto.unidade}</strong></span>
        <span>Previsão <strong>{valor.previsao.trim() ? `${decimal(valor.previsao)} ${produto.unidade}` : "Não informada"}</strong></span>
        {valor.justificativa.trim() && <small className="pedido-extra-note">Justificativa: {valor.justificativa}</small>}
      </div>)}</div>
      <p className="platform-helper">A Enpulse analisará o pedido e registrará a decisão. O envio não garante o volume solicitado.</p>
      {erro && <p className="platform-error" role="alert">{erro}</p>}
      <div className="platform-form-actions" style={{ gap: 10 }}><button className="platform-button platform-button-secondary" type="button" disabled={enviando} onClick={() => setEtapa("form")}>Corrigir</button><button className="platform-button" type="button" disabled={enviando || !janelaAberta} onClick={() => void enviar()}>{enviando ? "Enviando…" : "Confirmar e enviar"}</button></div>
    </div>}
  </section>;
}
