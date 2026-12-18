"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { consultarProgramacao, dataCurta, horarioLegivel, type ProgramacaoAtual } from "@/lib/platform/programacao-view";

type Base = { id: string; nome: string; fuso: string };
type Data = { dataAlvo: string; bombeios: number; escolhida: boolean };
type Regra = { id: string; baseId: string; vigenciaDesde: string; horarioInicio: string; horarioFim: string };

function hojeNaBase(fuso: string, agora = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: fuso,
    year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(agora);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}
function somarDias(data: string, dias: number) {
  const value = new Date(`${data}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + dias);
  return value.toISOString().slice(0, 10);
}
function diaSemana(data: string) { return new Date(`${data}T12:00:00Z`).getUTCDay(); }
function datasDoCiclo(dataEnvio: string): Data[] {
  const dia = diaSemana(dataEnvio);
  if (dia === 5) return [1, 2, 3].map((delta) => ({ dataAlvo: somarDias(dataEnvio, delta), bombeios: 1, escolhida: true }));
  if (dia >= 1 && dia <= 4) return [{ dataAlvo: somarDias(dataEnvio, 1), bombeios: 1, escolhida: true }];
  return [];
}
function dataInicial(fuso: string, agora = new Date()) {
  let data = hojeNaBase(fuso, agora);
  while ([0, 6].includes(diaSemana(data))) data = somarDias(data, 1);
  return data;
}
async function postJson(url: string, payload: unknown) {
  const response = await fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload), cache: "no-store",
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = body && typeof body === "object" && "mensagem" in body && typeof body.mensagem === "string"
      ? body.mensagem : "Não foi possível concluir. Confira os dados e tente novamente.";
    throw new Error(message);
  }
  return body;
}

export function ProgramacaoView({ bases, administrador, agoraIso, initialProgramacao, initialRegras }: {
  bases: Base[]; administrador: boolean; agoraIso: string;
  initialProgramacao: ProgramacaoAtual | null; initialRegras: Regra[];
}) {
  const agoraInicial = new Date(agoraIso);
  const [baseId, setBaseId] = useState(bases[0]?.id ?? "");
  const firstLoad = useRef({ baseId: bases[0]?.id ?? "", skip: true });
  const base = bases.find((item) => item.id === baseId);
  const [dataEnvio, setDataEnvio] = useState(() => dataInicial(bases[0]?.fuso ?? "America/Sao_Paulo", agoraInicial));
  const [modoVolume, setModoVolume] = useState<"por_data" | "total_periodo">("por_data");
  const [datas, setDatas] = useState<Data[]>(() => datasDoCiclo(dataInicial(bases[0]?.fuso ?? "America/Sao_Paulo", agoraInicial)));
  const [atual, setAtual] = useState<ProgramacaoAtual | null>(initialProgramacao);
  const [regras, setRegras] = useState<Regra[]>(initialRegras);
  const [regraDesde, setRegraDesde] = useState(() => somarDias(hojeNaBase(bases[0]?.fuso ?? "America/Sao_Paulo", agoraInicial), 1));
  const [regraInicio, setRegraInicio] = useState(initialRegras[0]?.horarioInicio.slice(0, 5) ?? "08:00");
  const [regraFim, setRegraFim] = useState(initialRegras[0]?.horarioFim.slice(0, 5) ?? "12:00");
  const [carregando, setCarregando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [salvandoRegra, setSalvandoRegra] = useState(false);
  const [erro, setErro] = useState("");
  const [mensagem, setMensagem] = useState("");

  const recarregar = useCallback(async (selectedBaseId: string, signal?: AbortSignal) => {
    if (!selectedBaseId) return;
    setCarregando(true);
    setErro("");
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
        const latest = [...rows].sort((a, b) => b.vigenciaDesde.localeCompare(a.vigenciaDesde))[0];
        if (latest) { setRegraInicio(latest.horarioInicio.slice(0, 5)); setRegraFim(latest.horarioFim.slice(0, 5)); }
      }
    } catch (cause) {
      if (!signal?.aborted) setErro(cause instanceof Error ? cause.message : "Não foi possível consultar a programação.");
    } finally { if (!signal?.aborted) setCarregando(false); }
  }, [administrador]);

  useEffect(() => {
    if (firstLoad.current.skip && firstLoad.current.baseId === baseId) { firstLoad.current.skip = false; return; }
    const controller = new AbortController();
    void recarregar(baseId, controller.signal);
    return () => controller.abort();
  }, [baseId, recarregar]);

  function trocarBase(id: string) {
    const selected = bases.find((item) => item.id === id);
    const nextDate = dataInicial(selected?.fuso ?? "America/Sao_Paulo");
    setBaseId(id); setDataEnvio(nextDate); setDatas(datasDoCiclo(nextDate)); setModoVolume("por_data");
    setRegraDesde(somarDias(hojeNaBase(selected?.fuso ?? "America/Sao_Paulo"), 1));
    setAtual(null); setRegras([]); setErro(""); setMensagem("");
  }
  function trocarData(value: string) {
    setDataEnvio(value); setDatas(datasDoCiclo(value)); setModoVolume("por_data"); setErro(""); setMensagem("");
  }
  const sexta = diaSemana(dataEnvio) === 5;
  const diasValidos = datas.filter((item) => item.escolhida);
  const totalBombeios = diasValidos.reduce((acc, item) => acc + item.bombeios, 0);
  const dadosValidos = Boolean(baseId) && datas.length > 0 && diasValidos.length > 0 && totalBombeios >= 1 && totalBombeios <= 3;

  async function publicar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErro(""); setMensagem("");
    if (!dadosValidos) { setErro("Escolha entre 1 e 3 bombeios nas datas permitidas."); return; }
    if (!window.confirm(`Publicar a programação de ${dataCurta(dataEnvio)} para ${base?.nome}? Os clientes poderão enviar pedidos na janela desta regra.`)) return;
    setEnviando(true);
    try {
      await postJson("/api/v1/admin/programacoes", {
        baseId, dataEnvio, modoVolume,
        datas: diasValidos.map((item) => ({ dataAlvo: item.dataAlvo, bombeios: item.bombeios })),
      });
      setMensagem("Programação publicada. A janela e as datas ficaram registradas para os clientes.");
      await recarregar(baseId);
    } catch (cause) { setErro(cause instanceof Error ? cause.message : "Não foi possível publicar."); }
    finally { setEnviando(false); }
  }

  async function salvarRegra(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErro(""); setMensagem("");
    if (!administrador) return;
    if (regraFim <= regraInicio) { setErro("O fim da janela deve ser posterior ao início."); return; }
    if (!window.confirm(`Registrar nova janela ${regraInicio}–${regraFim} com vigência a partir de ${dataCurta(regraDesde)}? Ciclos já publicados manterão a regra original.`)) return;
    setSalvandoRegra(true);
    try {
      await postJson("/api/v1/admin/regras-janela", {
        baseId, vigenciaDesde: regraDesde, horarioInicio: regraInicio, horarioFim: regraFim,
      });
      setMensagem("Nova regra registrada. Programações já publicadas mantêm seus horários.");
      await recarregar(baseId);
    } catch (cause) { setErro(cause instanceof Error ? cause.message : "Não foi possível salvar a regra."); }
    finally { setSalvandoRegra(false); }
  }

  if (!bases.length) return <div className="platform-card"><h2>Nenhuma base autorizada</h2><p>Peça ao administrador para liberar sua base antes de publicar ciclos.</p></div>;
  return <div className="prog-layout">
    <div className="prog-main">
      <section className="platform-card" aria-labelledby="prog-publicar-title">
        <div className="prog-card-title"><span className="prog-step">01</span><div><span className="platform-kicker">Ciclo operacional</span><h2 id="prog-publicar-title">Publicar programação</h2><p>Defina o dia de envio, as datas atendidas e a quantidade de bombeios.</p></div></div>
        <form onSubmit={(event) => void publicar(event)}>
          <div className="platform-form-grid">
            <div className="platform-field"><label htmlFor="prog-base">Base</label><select id="prog-base" value={baseId} onChange={(event) => trocarBase(event.target.value)}>{bases.map((item) => <option key={item.id} value={item.id}>{item.nome}</option>)}</select></div>
            <div className="platform-field"><label htmlFor="prog-data">Dia de envio</label><input id="prog-data" type="date" required value={dataEnvio} onChange={(event) => trocarData(event.target.value)} /></div>
          </div>
          {datas.length === 0 ? <div className="prog-warning" role="alert">A programação regular é publicada de segunda a sexta. Escolha um dia útil.</div> : <>
            <div className="prog-mode"><div><h3>Como o cliente informa os volumes?</h3><p>O modo escolhido vale para todos os pedidos deste ciclo.</p></div>
              <label><input type="radio" name="modo" checked={modoVolume === "por_data"} onChange={() => setModoVolume("por_data")} /> Por data</label>
              <label><input type="radio" name="modo" checked={modoVolume === "total_periodo"} disabled={!sexta} onChange={() => setModoVolume("total_periodo")} /> Total do período</label>
            </div>
            <fieldset className="prog-dates"><legend>Datas atendidas e bombeios</legend>{datas.map((item, index) => <div className="prog-date-row" key={item.dataAlvo}>
              <label><input type="checkbox" checked={item.escolhida} disabled={!sexta} onChange={(event) => setDatas((old) => old.map((row, i) => i === index ? { ...row, escolhida: event.target.checked } : row))} /><span>{dataCurta(item.dataAlvo)}</span></label>
              <div className="platform-field"><label htmlFor={`bombeios-${item.dataAlvo}`}>Bombeios</label><select id={`bombeios-${item.dataAlvo}`} value={item.bombeios} disabled={!item.escolhida || !sexta} onChange={(event) => setDatas((old) => old.map((row, i) => i === index ? { ...row, bombeios: Number(event.target.value) } : row))}><option value={1}>1</option><option value={2}>2</option><option value={3}>3</option></select></div>
            </div>)}</fieldset>
            <p className={dadosValidos ? "prog-count" : "prog-count prog-count-error"}>Total programado: <strong>{totalBombeios} de até 3 bombeios</strong>. {sexta ? "Selecione as datas que a operação atenderá." : "No ciclo comum, o pedido é para D+1."}</p>
          </>}
          {erro && <div className="platform-error" role="alert">{erro}</div>}
          {mensagem && <div className="prog-success" role="status">{mensagem}</div>}
          <div className="platform-form-actions"><button className="platform-button" type="submit" disabled={!dadosValidos || enviando}>{enviando ? "Publicando…" : "Publicar programação"}</button></div>
        </form>
      </section>
      {administrador && <section className="platform-card prog-rule-card" aria-labelledby="prog-regra-title">
        <div className="prog-card-title"><span className="prog-step">02</span><div><span className="platform-kicker">Parâmetro administrativo</span><h2 id="prog-regra-title">Janela de envio</h2><p>Base Paulínia inicia com 8h–12h. Mudanças entram em vigor na data indicada e não alteram ciclos publicados.</p></div></div>
        <form onSubmit={(event) => void salvarRegra(event)}><div className="prog-rule-grid">
          <div className="platform-field"><label htmlFor="regra-desde">Vigência desde</label><input id="regra-desde" type="date" required min={somarDias(hojeNaBase(base?.fuso ?? "America/Sao_Paulo"), 1)} value={regraDesde} onChange={(event) => setRegraDesde(event.target.value)} /></div>
          <div className="platform-field"><label htmlFor="regra-inicio">Abertura</label><input id="regra-inicio" type="time" required value={regraInicio} onChange={(event) => setRegraInicio(event.target.value)} /></div>
          <div className="platform-field"><label htmlFor="regra-fim">Fechamento</label><input id="regra-fim" type="time" required value={regraFim} onChange={(event) => setRegraFim(event.target.value)} /></div>
        </div><div className="platform-form-actions"><button className="platform-button platform-button-secondary" type="submit" disabled={salvandoRegra}>{salvandoRegra ? "Registrando…" : "Registrar nova regra"}</button></div></form>
        {!!regras.length && <div className="prog-rules-list"><h3>Regras registradas</h3><ul>{[...regras].sort((a, b) => b.vigenciaDesde.localeCompare(a.vigenciaDesde)).slice(0, 5).map((regra) => <li key={regra.id}><strong>Desde {dataCurta(regra.vigenciaDesde)}</strong><span>{regra.horarioInicio.slice(0, 5)}–{regra.horarioFim.slice(0, 5)}</span></li>)}</ul></div>}
      </section>}
    </div>
    <aside className="platform-card prog-current" aria-labelledby="prog-current-title">
      <span className="platform-kicker">Base selecionada</span><h2 id="prog-current-title">Programação de hoje</h2>
      {carregando && <p role="status">Consultando ciclo…</p>}
      {!carregando && !atual && <p>Nenhuma programação publicada para hoje em {base?.nome}. Programações futuras aparecerão na data de envio.</p>}
      {!carregando && atual && <>
        <span className={`platform-badge ${atual.situacao === "encerrada" ? "platform-badge-late" : ""}`}>{atual.situacao === "aberta" ? "Aberta" : atual.situacao === "agendada" ? "Agendada" : "Encerrada"}</span>
        <strong className="prog-current-date">{dataCurta(atual.dataEnvio)}</strong>
        <dl><div><dt>Janela</dt><dd>{atual.janelaInicio.slice(0, 5)}–{atual.janelaFim.slice(0, 5)} · {atual.fuso}</dd></div><div><dt>Fechamento</dt><dd>{horarioLegivel(atual.fechaEm, atual.fuso)}</dd></div><div><dt>Modo</dt><dd>{atual.modoVolume === "por_data" ? "Por data" : "Total do período"}</dd></div></dl>
        <h3>Datas atendidas</h3><ul>{atual.datas.map((item) => <li key={item.dataAlvo}><span>{dataCurta(item.dataAlvo)}</span><strong>{item.bombeios} {item.bombeios === 1 ? "bombeio" : "bombeios"}</strong></li>)}</ul>
      </>}
    </aside>
  </div>;
}
