"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { consultarProgramacao, dataCurta, horarioLegivel, type ProgramacaoAtual } from "@/lib/platform/programacao-view";

type Base = { id: string; nome: string };

export function ProgramacaoStatus({ bases, clienteId, podeSolicitar, initialProgramacao }: {
  bases: Base[]; clienteId: string; podeSolicitar: boolean; initialProgramacao: ProgramacaoAtual | null;
}) {
  const [baseId, setBaseId] = useState(bases[0]?.id ?? "");
  const [programacao, setProgramacao] = useState<ProgramacaoAtual | null>(initialProgramacao);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState("");
  const firstLoad = useRef({ baseId: bases[0]?.id ?? "", skip: true });

  useEffect(() => {
    if (!baseId) return;
    if (firstLoad.current.skip && firstLoad.current.baseId === baseId) { firstLoad.current.skip = false; return; }
    const controller = new AbortController();
    setCarregando(true);
    setErro("");
    consultarProgramacao(baseId, controller.signal)
      .then(setProgramacao)
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setErro(cause instanceof Error ? cause.message : "Não foi possível consultar a programação.");
      })
      .finally(() => { if (!controller.signal.aborted) setCarregando(false); });
    return () => controller.abort();
  }, [baseId]);
  useEffect(() => {
    if (!programacao) return;
    const transition = programacao.situacao === "agendada" ? programacao.abreEm
      : programacao.situacao === "aberta" ? programacao.fechaEm : programacao.proximaAbertura;
    if (!transition) return;
    const delay = Math.max(1000, Math.min(60_000, new Date(transition).getTime() - Date.now() + 500));
    const timer = window.setTimeout(() => { void consultarProgramacao(baseId).then(setProgramacao).catch(() => setErro("Não foi possível atualizar a janela.")); }, delay);
    return () => window.clearTimeout(timer);
  }, [baseId, programacao]);

  return <section className="platform-card programacao-summary" aria-labelledby="programacao-ativa-title">
    <div className="programacao-summary-head">
      <div><span className="platform-kicker">Horário oficial da base</span><h2 id="programacao-ativa-title">Janela de envio</h2></div>
      {bases.length > 1 && <div className="platform-field"><label htmlFor="programacao-base">Base</label><select id="programacao-base" value={baseId} onChange={(event) => setBaseId(event.target.value)}>{bases.map((base) => <option value={base.id} key={base.id}>{base.nome}</option>)}</select></div>}
    </div>
    {carregando && <p role="status">Consultando a janela…</p>}
    {erro && <div className="platform-error" role="alert">{erro}</div>}
    {!carregando && !erro && !programacao && <p>Não foi possível identificar a janela desta base. Contate a Enpulse.</p>}
    {!carregando && !erro && programacao && <>
      <div className="programacao-metrics">
        <div><small>Situação</small><strong>{programacao.situacao === "aberta" ? "Aberta para envio" : programacao.situacao === "agendada" ? "Aguardando abertura" : "Janela encerrada"}</strong></div>
        <div><small>Pedido para</small><strong>{dataCurta(programacao.dataOperacional ?? programacao.dataEnvio)}</strong></div>
        <div><small>Fechamento</small><strong>{horarioLegivel(programacao.fechaEm, programacao.fuso)}</strong></div>
      </div>
      <p className="programacao-dates">Abertura: {horarioLegivel(programacao.abreEm, programacao.fuso)} · Fuso: {programacao.fuso}.</p>
      {programacao.situacao === "agendada" && <p className="platform-helper">Este pedido abre em {horarioLegivel(programacao.abreEm, programacao.fuso)}.</p>}
      {programacao.situacao === "encerrada" && programacao.proximaData && <p className="platform-helper">Próximo dia: {dataCurta(programacao.proximaData)}. Abertura: {horarioLegivel(programacao.proximaAbertura, programacao.fuso)}.</p>}
      {podeSolicitar && <Link className="platform-button" href={`/cliente/novo?cliente=${encodeURIComponent(clienteId)}&base=${encodeURIComponent(baseId)}`} data-platform-nav>{programacao.situacao === "aberta" ? "Fazer pedido" : "Ver pedido e próxima janela"}</Link>}
    </>}
  </section>;
}
