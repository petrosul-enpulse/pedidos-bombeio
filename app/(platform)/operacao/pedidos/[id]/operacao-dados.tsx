"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

type Produto = { codigo: string; nome: string; unidade: string };
type Snapshot = {
  id: string; produto_codigo: string; data_referencia: string;
  saldo_m3: number | string; saida_media_dia_m3: number | string | null;
  periodo_media_dias: number | null; origem: string; coletado_em: string;
  observacao: string | null;
};
type Checkpoint = { id: string; etapa: string; ocorrido_em: string; referencia: string | null };
type Notificacao = { id: number; destinatario: string; estado: string; tentativas: number; enviada_em: string | null };

const dateTime = (value: string) => new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric",
  hour: "2-digit", minute: "2-digit",
}).format(new Date(value));
const decimal = (value: number | string) => new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 3,
}).format(Number(value));
const localDateTimeValue = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

export function OperacaoDados({ pedidoId, clienteId, baseId, status, papel,
  produtos, snapshots, checkpoints, notificacoes, limiteFrescorHoras, hojeBrasil,
  servidorAgoraMs, carregamentoErro }: {
  pedidoId: string; clienteId: string; baseId: string; status: string; papel: string;
  produtos: Produto[]; snapshots: Snapshot[]; checkpoints: Checkpoint[];
  notificacoes: Notificacao[]; limiteFrescorHoras: number; hojeBrasil: string;
  servidorAgoraMs: number; carregamentoErro: boolean;
}) {
  const router = useRouter();
  const [produtoCodigo, setProdutoCodigo] = useState(produtos[0]?.codigo ?? "");
  const [dataReferencia, setDataReferencia] = useState(hojeBrasil);
  const [saldo, setSaldo] = useState("");
  const [serie,setSerie]=useState("");
  const valoresSerie=serie.trim().split(/[;\n\t]/).map(v=>v.trim().replace(",","."));
  const serieValida=valoresSerie.length===7 && valoresSerie.every(v=>/^\d{1,9}(\.\d{1,3})?$/.test(v));
  const [media, setMedia] = useState("");
  const [periodo, setPeriodo] = useState("7");
  const [origem, setOrigem] = useState("");
  const [coletadoEm, setColetadoEm] = useState("");
  const [observacao, setObservacao] = useState("");
  const [checkpointData, setCheckpointData] = useState("");
  const [checkpointReferencia, setCheckpointReferencia] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [sucesso, setSucesso] = useState("");
  const [limiteEditado, setLimiteEditado] = useState(String(limiteFrescorHoras));
  const [agoraMs, setAgoraMs] = useState(servidorAgoraMs);
  const podeRegistrar = ["operador", "gestor", "administrador"].includes(papel);
  useEffect(() => {
    setColetadoEm(localDateTimeValue());
    setCheckpointData(localDateTimeValue());
    setAgoraMs(Date.now());
    const timer = window.setInterval(() => setAgoraMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  async function post(url: string, body?: Record<string, unknown>) {
    setOcupado(true); setErro(""); setSucesso("");
    try {
      const response = await fetch(url, {
        method: "POST", cache: "no-store",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.mensagem ?? "Não foi possível salvar.");
      router.refresh();
      return true;
    } catch (cause) {
      setErro(cause instanceof Error ? cause.message : "Não foi possível salvar.");
      return false;
    } finally { setOcupado(false); }
  }

  async function registrarSnapshot(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const coleta = new Date(coletadoEm);
    if (!Number.isFinite(coleta.getTime())) { setErro("Informe uma data de coleta válida."); return; }
    if(serie.trim()&&!serieValida){setErro("Confira os sete volumes, inclusive zero.");return;}
    if (await post(serie.trim()?"/api/v1/operacao/series":"/api/v1/operacao/snapshots", {
      saidas:serie.trim()?valoresSerie.map(Number):undefined,
      clienteId, baseId, produtoCodigo, dataReferencia, saldoM3: saldo,
      saidaMediaDiaM3: media.trim() ? media : null,
      periodoMediaDias: media.trim() ? Number(periodo) : null,
      origem, coletadoEm: coleta.toISOString(),
      observacao: observacao.trim() || null,
    })) {
      setSucesso("Dado operacional registrado com origem e horário.");
      setSerie(""); setSaldo(""); setMedia(""); setOrigem(""); setObservacao("");
    }
  }

  async function registrarCheckpoint(etapa: "canal_cliente" | "confirmacao_base") {
    const ocorrido = new Date(checkpointData);
    if (!Number.isFinite(ocorrido.getTime())) { setErro("Informe uma data válida para o marco externo."); return; }
    const label = etapa === "canal_cliente" ? "a ação do cliente no Canal Petrobras" : "a confirmação da base";
    if (!window.confirm(`Registrar manualmente ${label}? O sistema não executa esta ação externa.`)) return;
    if (await post("/api/v1/operacao/checkpoints", {
      pedidoId, etapa, ocorridoEm: ocorrido.toISOString(),
      referencia: checkpointReferencia.trim() || null,
    })) {
      setSucesso("Marco externo registrado manualmente.");
      setCheckpointReferencia("");
    }
  }

  if (carregamentoErro) return <section className="platform-card platform-section">
    <h2>Dados operacionais</h2><p className="platform-error" role="alert">
      Não foi possível consultar snapshots ou devolutivas. Confira a migração do schema e tente novamente.
    </p></section>;

  const latest = new Map<string, Snapshot>();
  for (const snap of snapshots) if (!latest.has(snap.produto_codigo)) latest.set(snap.produto_codigo, snap);
  return <>
    <section className="platform-section" aria-labelledby="dados-title">
      <div className="platform-section-title"><div><span className="platform-kicker">Bancada de análise</span>
        <h2 id="dados-title">Saldo e saída por produto</h2></div>
        <span className="platform-badge">Sem sugestão automática</span></div>
      <p>Os dados abaixo foram registrados manualmente. Origem, coleta e frescor aparecem em cada produto; a decisão de volume é sempre humana.</p>
      <div className="op-data-grid">{produtos.map((produto) => {
        const snap = latest.get(produto.codigo);
        const idadeHoras = snap ? (agoraMs - new Date(snap.coletado_em).getTime()) / 3_600_000 : null;
        const vencido = idadeHoras == null || !Number.isFinite(idadeHoras) || idadeHoras > limiteFrescorHoras;
        const media = snap?.saida_media_dia_m3 == null ? null : Number(snap.saida_media_dia_m3);
        const dias = snap && media && media > 0 ? Number(snap.saldo_m3) / media : null;
        return <article className="platform-card op-data-card" key={produto.codigo}>
          <div className="op-data-card-head"><h3>{produto.nome}</h3><span className={vencido ? "platform-badge platform-badge-late" : "platform-badge"}>
            {snap ? vencido ? "Dado vencido" : "Dado atual" : "Dado ausente"}</span></div>
          {snap ? <>
            <div className="op-data-metrics"><div><span>Saldo</span><strong>{decimal(snap.saldo_m3)} {produto.unidade}</strong></div>
              <div><span>Saída média diária</span><strong>{media == null ? "Não informada" : `${decimal(media)} ${produto.unidade}`}</strong></div>
              <div><span>Dias de estoque</span><strong>{dias == null ? "Não calculável" : decimal(dias)}</strong></div></div>
            <p>Origem: <strong>{snap.origem}</strong> · Coletado em {dateTime(snap.coletado_em)} · Período da média: {snap.periodo_media_dias ?? "—"} dias</p>
            {snap.observacao && <p>Observação: {snap.observacao}</p>}
          </> : <p>Sem saldo e saída registrados para esta distribuidora. Revisão manual necessária.</p>}
        </article>;
      })}</div>
      <p className="platform-helper">Frescor configurado: {limiteFrescorHoras} horas. Dias de estoque = saldo ÷ saída média diária, quando a média é positiva; isto não é uma recomendação de bombeio.</p>
    </section>
    {podeRegistrar && <section className="platform-card platform-section" aria-labelledby="registrar-dados-title">
      <span className="platform-kicker">Registro auditável</span><h2 id="registrar-dados-title">Adicionar dado operacional</h2>
      <form className="op-data-form" onSubmit={(event) => void registrarSnapshot(event)}>
        <div className="platform-field"><label htmlFor="snap-produto">Produto</label><select id="snap-produto" value={produtoCodigo} onChange={(event) => setProdutoCodigo(event.target.value)}>
          {produtos.map((produto) => <option key={produto.codigo} value={produto.codigo}>{produto.nome}</option>)}</select></div>
        <div className="platform-field"><label htmlFor="snap-data">Data de referência</label><input id="snap-data" type="date" max={hojeBrasil} required value={dataReferencia} onChange={(event) => setDataReferencia(event.target.value)} /></div>
        <div className="platform-field"><label htmlFor="snap-saldo">Saldo (m³)</label><input id="snap-saldo" type="number" min="0" step="0.001" required value={saldo} onChange={(event) => setSaldo(event.target.value)} /></div>
        <div className="platform-field"><label htmlFor="snap-serie">Saídas dos sete dias anteriores (m³)</label><textarea id="snap-serie" value={serie} onChange={e=>setSerie(e.target.value)} placeholder="Cole sete volumes em ordem cronológica, separados por ponto e vírgula"/><small>{serieValida?"Prévia da média: "+(valoresSerie.reduce((a,b)=>a+Number(b),0)/7).toFixed(3)+" m³/dia":"Ou informe abaixo a média conferida na origem."}</small></div>
        <div className="platform-field"><label htmlFor="snap-media">Saída média diária (m³, opcional)</label><input id="snap-media" disabled={Boolean(serie.trim())} type="number" min="0" step="0.001" value={media} onChange={(event) => setMedia(event.target.value)} /></div>
        <div className="platform-field"><label htmlFor="snap-periodo">Período da média (dias)</label><input id="snap-periodo" type="number" min="1" max="365" disabled={!media.trim()} value={periodo} onChange={(event) => setPeriodo(event.target.value)} /></div>
        <div className="platform-field"><label htmlFor="snap-coleta">Coletado em</label><input id="snap-coleta" type="datetime-local" required value={coletadoEm} onChange={(event) => setColetadoEm(event.target.value)} /></div>
        <div className="platform-field op-data-wide"><label htmlFor="snap-origem">Origem do dado</label><input id="snap-origem" required minLength={2} maxLength={120} value={origem} onChange={(event) => setOrigem(event.target.value)} placeholder="Ex.: relatório de estoque recebido por e-mail" /></div>
        <div className="platform-field op-data-wide"><label htmlFor="snap-observacao">Observação interna (opcional)</label><textarea id="snap-observacao" maxLength={1000} value={observacao} onChange={(event) => setObservacao(event.target.value)} /></div>
        <div className="op-data-wide"><button className="platform-button" disabled={ocupado || !produtos.length} type="submit">Registrar dado</button></div>
      </form>
    </section>}
    {papel === "administrador" && <section className="platform-card platform-section" aria-labelledby="frescor-title">
      <h2 id="frescor-title">Frescor dos dados nesta base</h2><p>Defina quantas horas um snapshot pode ser apresentado como atual. Alterações ficam na trilha administrativa.</p>
      <form className="op-compact-form" onSubmit={async (event) => { event.preventDefault(); if (await post("/api/v1/admin/frescor", { baseId, limiteHoras: Number(limiteEditado) })) setSucesso("Frescor atualizado."); }}>
        <label htmlFor="frescor-horas">Limite em horas</label><input id="frescor-horas" type="number" min="1" max="168" required value={limiteEditado} onChange={(event) => setLimiteEditado(event.target.value)} />
        <button className="platform-button" disabled={ocupado} type="submit">Salvar regra</button>
      </form>
    </section>}
    <section className="platform-section" aria-labelledby="devolutivas-title"><span className="platform-kicker">Comunicação</span><h2 id="devolutivas-title">Devolutivas</h2>
      {notificacoes.length ? <div className="platform-table-wrap"><table className="platform-table"><thead><tr><th>Destinatário</th><th>Estado</th><th>Tentativas</th><th>Último envio</th><th>Ação</th></tr></thead>
        <tbody>{notificacoes.map((n) => <tr key={n.id}><td>{n.destinatario}</td><td>{n.estado}</td><td>{n.tentativas}</td><td>{n.enviada_em ? dateTime(n.enviada_em) : "—"}</td><td>
          {podeRegistrar && (n.estado === "falha" || n.tentativas >= 10) && <button type="button" className="platform-link-button" disabled={ocupado} onClick={async () => { if (await post(`/api/v1/operacao/notificacoes/${n.id}/reprocessar`)) setSucesso("Reprocessamento solicitado."); }}>Reprocessar</button>}
        </td></tr>)}</tbody></table></div> : <div className="platform-card"><p>Ainda não há devolutiva gerada para este pedido.</p></div>}
    </section>
    <section className="platform-section" aria-labelledby="marcos-title"><span className="platform-kicker">Etapas fora da plataforma</span><h2 id="marcos-title">Marcos externos</h2>
      <p>Registros manuais de ações feitas fora da plataforma. O prazo de referência é 15h para o cliente no Canal Petrobras e 15h30 para a confirmação da base.</p>
      <div className="op-data-grid">{([
        ["canal_cliente", "Canal Petrobras · cliente · 15h"],
        ["confirmacao_base", "Confirmação da base · 15h30"],
      ] as const).map(([etapa, titulo]) => {
        const registro = checkpoints.find((item) => item.etapa === etapa);
        return <article className="platform-card op-data-card" key={etapa}><h3>{titulo}</h3>
          {registro ? <p>Registrado manualmente: <strong>{dateTime(registro.ocorrido_em)}</strong>{registro.referencia ? ` · Referência: ${registro.referencia}` : ""}</p>
            : <p>Ainda não informado.</p>}
          {!registro && status === "confirmado" && podeRegistrar && <button className="platform-button platform-button-secondary" type="button" disabled={ocupado} onClick={() => void registrarCheckpoint(etapa)}>Registrar marco</button>}
        </article>;
      })}</div>
      {status === "confirmado" && podeRegistrar && checkpoints.length < 2 && <div className="platform-card op-checkpoint-fields">
        <div className="platform-field"><label htmlFor="checkpoint-data">Horário da ação externa</label><input id="checkpoint-data" type="datetime-local" value={checkpointData} onChange={(event) => setCheckpointData(event.target.value)} /></div>
        <div className="platform-field"><label htmlFor="checkpoint-ref">Referência ou comprovante (opcional)</label><input id="checkpoint-ref" maxLength={500} value={checkpointReferencia} onChange={(event) => setCheckpointReferencia(event.target.value)} /></div>
      </div>}
    </section>
    {erro && <p className="platform-error platform-section" role="alert">{erro}</p>}
    {sucesso && <p className="platform-form-message platform-section" role="status">{sucesso}</p>}
  </>;
}
