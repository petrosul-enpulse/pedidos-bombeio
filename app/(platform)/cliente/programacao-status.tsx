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

  return <section className="platform-card programacao-summary" aria-labelledby="programacao-ativa-title">
    <div className="programacao-summary-head">
      <div><span className="platform-kicker">Programação oficial</span><h2 id="programacao-ativa-title">Janela de pedidos de hoje</h2></div>
      {bases.length > 1 && <div className="platform-field"><label htmlFor="programacao-base">Base</label><select id="programacao-base" value={baseId} onChange={(event) => setBaseId(event.target.value)}>{bases.map((base) => <option value={base.id} key={base.id}>{base.nome}</option>)}</select></div>}
    </div>
    {carregando && <p role="status">Consultando a programação publicada…</p>}
    {erro && <div className="platform-error" role="alert">{erro}</div>}
    {!carregando && !erro && !programacao && <p>Não há programação publicada para hoje nesta base. A Enpulse informará a próxima janela.</p>}
    {!carregando && !erro && programacao && <>
      <div className="programacao-metrics">
        <div><small>Situação</small><strong>{programacao.situacao === "aberta" ? "Aberta para envio" : programacao.situacao === "agendada" ? "Aguardando abertura" : "Janela encerrada"}</strong></div>
        <div><small>Prazo oficial</small><strong>{horarioLegivel(programacao.fechaEm, programacao.fuso)}</strong></div>
        <div><small>Modo de volumes</small><strong>{programacao.modoVolume === "por_data" ? "Por data" : "Total do período"}</strong></div>
      </div>
      <p className="programacao-dates"><strong>Datas atendidas:</strong> {programacao.datas.map((item) => `${dataCurta(item.dataAlvo)} (${item.bombeios} ${item.bombeios === 1 ? "bombeio" : "bombeios"})`).join(" · ")}</p>
      {podeSolicitar && programacao.situacao === "aberta" && <Link className="platform-button" href={`/cliente/novo?cliente=${encodeURIComponent(clienteId)}&base=${encodeURIComponent(baseId)}`} data-platform-nav>Preparar pedido desta janela</Link>}
      {podeSolicitar && programacao.situacao !== "aberta" && <p className="platform-helper">O envio será liberado apenas durante a janela publicada.</p>}
    </>}
  </section>;
}
