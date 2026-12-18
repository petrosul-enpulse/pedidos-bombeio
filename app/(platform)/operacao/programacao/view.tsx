"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { consultarProgramacao, dataCurta, horarioLegivel, type ProgramacaoAtual } from "@/lib/platform/programacao-view";

type Base = { id: string; nome: string; fuso: string };
type Regra = { id: string; baseId: string; vigenciaDesde: string; horarioInicio: string; horarioFim: string; liberarProximoAposCorte: boolean };

function dataNaBase(fuso: string, agora = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: fuso,
    year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(agora);
  const p = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${p("year")}-${p("month")}-${p("day")}`;
}
function proximoDia(data: string) {
  const value = new Date(`${data}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 10);
}

export function ProgramacaoView({ bases, administrador, agoraIso, initialProgramacao, initialRegras }: {
  bases: Base[]; administrador: boolean; agoraIso: string;
  initialProgramacao: ProgramacaoAtual | null; initialRegras: Regra[];
}) {
  const [baseId, setBaseId] = useState(bases[0]?.id ?? "");
  const base = bases.find((item) => item.id === baseId);
  const [atual, setAtual] = useState(initialProgramacao);
  const [regras, setRegras] = useState(initialRegras);
  const [vigenciaDesde, setVigenciaDesde] = useState(() => proximoDia(dataNaBase(bases[0]?.fuso ?? "America/Sao_Paulo", new Date(agoraIso))));
  const [inicio, setInicio] = useState(initialRegras[0]?.horarioInicio.slice(0, 5) ?? "08:00");
  const [fim, setFim] = useState(initialRegras[0]?.horarioFim.slice(0, 5) ?? "12:00");
  const [imediata, setImediata] = useState(initialRegras[0]?.liberarProximoAposCorte ?? false);
  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const [mensagem, setMensagem] = useState("");
  const firstLoad = useRef(true);

  const recarregar = useCallback(async (selectedBaseId: string, signal?: AbortSignal) => {
    if (!selectedBaseId) return;
    setCarregando(true); setErro("");
    try {
      const [programacao, response] = await Promise.all([
        consultarProgramacao(selectedBaseId, signal),
        administrador ? fetch(`/api/v1/admin/regras-janela?baseId=${encodeURIComponent(selectedBaseId)}`, { cache: "no-store", signal }) : Promise.resolve(null),
      ]);
      if (signal?.aborted) return;
      setAtual(programacao);
      if (response) {
        const body: unknown = await response.json().catch(() => null);
        if (!response.ok) throw new Error("Não foi possível consultar as regras da janela.");
        const rows = body && typeof body === "object" && "regras" in body && Array.isArray(body.regras)
          ? body.regras as Regra[] : [];
        setRegras(rows);
        const latest = rows[0];
        if (latest) {
          setInicio(latest.horarioInicio.slice(0, 5));
          setFim(latest.horarioFim.slice(0, 5));
          setImediata(latest.liberarProximoAposCorte);
        }
      }
    } catch (cause) {
      if (!signal?.aborted) setErro(cause instanceof Error ? cause.message : "Não foi possível consultar a janela.");
    } finally { if (!signal?.aborted) setCarregando(false); }
  }, [administrador]);

  useEffect(() => {
    if (firstLoad.current) { firstLoad.current = false; return; }
    const controller = new AbortController();
    void recarregar(baseId, controller.signal);
    return () => controller.abort();
  }, [baseId, recarregar]);

  function trocarBase(id: string) {
    const selected = bases.find((item) => item.id === id);
    setBaseId(id); setAtual(null); setRegras([]); setErro(""); setMensagem("");
    setVigenciaDesde(proximoDia(dataNaBase(selected?.fuso ?? "America/Sao_Paulo")));
  }

  async function salvar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setErro(""); setMensagem("");
    if (!base || inicio >= fim) { setErro("O fechamento deve ser posterior à abertura."); return; }
    setSalvando(true);
    try {
      const response = await fetch("/api/v1/admin/regras-janela", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ baseId, vigenciaDesde, horarioInicio: inicio,
          horarioFim: fim, liberarProximoAposCorte: imediata }),
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body && typeof body === "object" && "mensagem" in body && typeof body.mensagem === "string"
        ? body.mensagem : "Não foi possível salvar a janela.");
      setMensagem("Janela registrada. A nova regra valerá a partir da data indicada.");
      await recarregar(baseId);
    } catch (cause) { setErro(cause instanceof Error ? cause.message : "Não foi possível salvar a janela."); }
    finally { setSalvando(false); }
  }

  if (!bases.length) return <div className="platform-card"><h2>Nenhuma base autorizada</h2><p>Peça ao administrador para liberar sua base.</p></div>;
  return <div className="prog-layout">
    <div className="prog-main">
      <section className="platform-card prog-rule-card" aria-labelledby="prog-regra-title">
        <div className="prog-card-title"><div><span className="platform-kicker">Regra da base</span><h2 id="prog-regra-title">Janela de envio</h2><p>O sistema abre e fecha os ciclos automaticamente. Horários são sempre os da base.</p></div></div>
        <div className="platform-field" style={{ maxWidth: 340, marginBottom: 20 }}><label htmlFor="prog-base">Base</label><select id="prog-base" value={baseId} onChange={(event) => trocarBase(event.target.value)}>{bases.map((item) => <option key={item.id} value={item.id}>{item.nome}</option>)}</select></div>
        {administrador ? <form onSubmit={(event) => void salvar(event)}>
          <div className="prog-rule-grid">
            <div className="platform-field"><label htmlFor="regra-desde">Vigência desde</label><input id="regra-desde" type="date" required min={proximoDia(dataNaBase(base?.fuso ?? "America/Sao_Paulo"))} value={vigenciaDesde} onChange={(event) => setVigenciaDesde(event.target.value)} /></div>
            <div className="platform-field"><label htmlFor="regra-inicio">Abertura diária</label><input id="regra-inicio" type="time" required value={inicio} onChange={(event) => setInicio(event.target.value)} /></div>
            <div className="platform-field"><label htmlFor="regra-fim">Fechamento</label><input id="regra-fim" type="time" required value={fim} onChange={(event) => setFim(event.target.value)} /></div>
          </div>
          <label className="prog-next-choice"><input type="checkbox" checked={imediata} onChange={(event) => setImediata(event.target.checked)} /> Liberar o pedido do próximo dia imediatamente após o fechamento</label>
          <p className="platform-helper">{imediata ? "Após o corte, o formulário indicará a data de amanhã. A abertura diária vale somente quando não houver corte anterior." : "Após o corte, o próximo pedido abre no horário diário configurado para o dia seguinte."}</p>
          <div className="platform-form-actions"><button className="platform-button" type="submit" disabled={salvando}>{salvando ? "Salvando…" : "Salvar janela"}</button></div>
        </form> : <p>Somente o administrador altera esta janela. A regra vigente pode ser consultada no ciclo ao lado.</p>}
        {erro && <div className="platform-error" role="alert">{erro}</div>}
        {mensagem && <div className="prog-success" role="status">{mensagem}</div>}
        {!!regras.length && <div className="prog-rules-list"><h3>Regras registradas</h3><ul>{regras.slice(0, 5).map((regra) => <li key={regra.id}><strong>Desde {dataCurta(regra.vigenciaDesde)}</strong><span>{regra.horarioInicio.slice(0, 5)}–{regra.horarioFim.slice(0, 5)} · {regra.liberarProximoAposCorte ? "próximo dia imediato" : "abertura diária"}</span></li>)}</ul></div>}
      </section>
    </div>
    <aside className="platform-card prog-current" aria-labelledby="prog-current-title">
      <span className="platform-kicker">Base selecionada</span><h2 id="prog-current-title">Ciclo vigente</h2>
      {carregando && <p role="status">Consultando janela…</p>}
      {!carregando && !atual && <p>Não foi possível encontrar a regra da base.</p>}
      {!carregando && atual && <>
        <span className={`platform-badge ${atual.situacao === "encerrada" ? "platform-badge-late" : ""}`}>{atual.situacao === "aberta" ? "Aberta" : atual.situacao === "agendada" ? "Aguardando abertura" : "Encerrada"}</span>
        <strong className="prog-current-date">Pedido de {dataCurta(atual.dataOperacional ?? atual.dataEnvio)}</strong>
        <dl><div><dt>Abre</dt><dd>{horarioLegivel(atual.abreEm, atual.fuso)}</dd></div><div><dt>Fecha</dt><dd>{horarioLegivel(atual.fechaEm, atual.fuso)}</dd></div><div><dt>Próximo dia</dt><dd>{atual.liberarProximoAposCorte ? "Imediato após o corte" : "Na abertura diária"}</dd></div><div><dt>Fuso oficial</dt><dd>{atual.fuso}</dd></div></dl>
        {atual.proximaData && <p className="platform-helper">Próximo dia: <strong>{dataCurta(atual.proximaData)}</strong>, abertura {horarioLegivel(atual.proximaAbertura, atual.fuso)}.</p>}
      </>}
    </aside>
  </div>;
}
