import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PLATFORM_SCHEMA, platformConfigured } from "@/lib/platform/config";
import { getRequestIdentity, getRequestUser } from "@/lib/platform/request-context";
import { AccessConflict } from "../../../access-conflict";
import { SetupPending } from "../../../setup-pending";
import { OperacaoActions } from "./operacao-actions";
import { OperacaoProgramadaActions } from "./operacao-programada-actions";
import { Reprocessar } from "../../reprocessar";
import { rotuloParecer } from "../../parecer";
import { AtualizarParecer } from "../../atualizar-parecer";
import { OperacaoDados } from "./operacao-dados";
import "./operacao-dados.css";

export const dynamic = "force-dynamic";

function hojeBrasil() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export default async function PedidoOperacaoPage({ params }: { params: Promise<{ id: string }> }) {
  if (!platformConfigured()) return <SetupPending />;
  const { id } = await params;
  const { supabase, user } = await getRequestUser();
  if (!user) redirect("/acesso?destino=operacao");
  const db = supabase.schema(PLATFORM_SCHEMA);
  const [identity, pedidoResult] = await Promise.all([
    getRequestIdentity().catch(() => null),
    db.from("pedidos").select(`
      id, protocolo, cliente_id, base_id, data_operacional, data_envio_legado, origem_sistema,
      status, dentro_prazo, enviado_em, fuso_aplicado, versao, programacao_id, modo_volume_aplicado,
      cliente:clientes!pedidos_cliente_id_fkey(razao_social, cnpj),
      base:bases!pedidos_base_id_fkey(nome),
      itens:pedido_itens(produto_codigo, produto_nome, unidade, volume_solicitado, previsao_venda_d1, volume_confirmado, motivo_ajuste),
      eventos:pedido_eventos(id, tipo, criado_em, dados, publico),
      programados:pedido_itens_programados(id, produto_codigo, produto_nome, unidade, data_alvo, volume_solicitado, previsao_saida, justificativa_saida_extraordinaria, volume_confirmado, motivo_ajuste),
      checkpoints:checkpoints_externos(id, etapa, ocorrido_em, referencia)
    `)
      .eq("id", id).maybeSingle(),
  ]);
  if (!identity) {
    return <main className="platform-content"><p className="platform-error" role="alert">Não foi possível conferir seu acesso. Tente novamente.</p></main>;
  }
  if (identity.kind === "conflict") return <AccessConflict />;
  if (identity.kind !== "enpulse") notFound();
  if (pedidoResult.error) return <main className="platform-content"><p className="platform-error" role="alert">Não foi possível carregar o pedido. Atualize a página.</p></main>;
  const { data: pedido } = pedidoResult;
  if (!pedido) notFound();
  const itens = (pedido.itens ?? []).sort((a, b) => a.produto_codigo.localeCompare(b.produto_codigo));
  const eventos = (pedido.eventos ?? []).sort((a, b) => a.criado_em.localeCompare(b.criado_em));
  const programados = (pedido.programados ?? []).sort((a, b) =>
    (a.data_alvo ?? "").localeCompare(b.data_alvo ?? "") || a.produto_codigo.localeCompare(b.produto_codigo));
  const justificativas = programados.filter((item) => item.justificativa_saida_extraordinaria?.trim());
  const checkpoints = (pedido.checkpoints ?? []).sort((a, b) => a.ocorrido_em.localeCompare(b.ocorrido_em));
  const [snapshotResults, notificacoesResult, parametrosResult, parecerResult] = await Promise.all([
    Promise.all([...new Set(itens.map((item) => item.produto_codigo))]
      .map((codigo) => db.from("snapshots_operacionais")
        .select("id, produto_codigo, data_referencia, saldo_m3, saida_media_dia_m3, periodo_media_dias, origem, coletado_em, observacao")
        .eq("cliente_id", pedido.cliente_id).eq("base_id", pedido.base_id)
        .eq("produto_codigo", codigo).order("coletado_em", { ascending: false }).limit(1))),
    eventos.length ? db.from("notificacoes_outbox")
      .select("id, destinatario, estado, tentativas, enviada_em")
      .in("evento_id", eventos.map((evento) => evento.id)).order("id")
      : Promise.resolve({ data: [], error: null }),
    db.from("parametros_analise").select("limite_frescor_horas")
      .eq("base_id", pedido.base_id).maybeSingle(),
    db.from("pareceres_ia").select("estado,recomendacao,resumo,achados,modelo,politica,concluido_em").eq("pedido_id", pedido.id).maybeSingle(),
  ]);
  const snapshots = snapshotResults.flatMap((result) => result.data ?? []);
  const cliente = Array.isArray(pedido.cliente) ? pedido.cliente[0] : pedido.cliente;
  const base = Array.isArray(pedido.base) ? pedido.base[0] : pedido.base;
  const { data: notificacoes, error: notificacoesErro } = notificacoesResult;
  const dadosErro = Boolean(snapshotResults.some((result) => result.error) ||
    parametrosResult.error || notificacoesErro);
  const produtos = itens.map((item) => ({ codigo: item.produto_codigo,
    nome: item.produto_nome, unidade: item.unidade }));

  return <main className="platform-content">
    <div className="platform-page-heading"><div><Link href="/operacao">← Voltar à fila</Link><span className="platform-kicker" style={{ display: "block", marginTop: 20 }}>Bancada de decisão · {base?.nome ?? "Base"}</span>
      <h1>{pedido.protocolo}</h1><p>{cliente?.razao_social ?? "Cliente"} · {cliente?.cnpj ?? ""} · {pedido.origem_sistema === "legado"
        ? `Enviado no legado em ${pedido.data_envio_legado ?? pedido.data_operacional} · data alvo original não registrada`
        : `Programação de ${pedido.data_operacional}`}</p></div>
      <span className="platform-badge">{pedido.status.replaceAll("_", " ")}</span></div>
    <div className="platform-grid">
      <div className="platform-card platform-stat"><span className="platform-kicker">Situação</span><strong style={{ fontSize: 22, textTransform: "capitalize" }}>{pedido.status.replaceAll("_", " ")}</strong></div>
      <div className="platform-card platform-stat"><span className="platform-kicker">Prazo</span><strong style={{ fontSize: 22 }}>{pedido.dentro_prazo ? "No prazo" : "Após corte"}</strong></div>
      <div className="platform-card platform-stat"><span className="platform-kicker">Modo de volume</span><strong style={{ fontSize: 22 }}>{pedido.modo_volume_aplicado === "total_periodo" ? "Total do período" : pedido.modo_volume_aplicado === "por_data" ? "Por data" : "Legado"}</strong><small>Versão {pedido.versao}</small></div>
    </div>
    <section className="platform-section"><span className="platform-kicker">Pedido do cliente</span><h2>Volumes solicitados e decididos</h2><div className="platform-table-wrap"><table className="platform-table">
      <thead><tr><th>Data alvo</th><th>Produto</th><th>Solicitado</th><th>Previsão de saída</th><th>Decidido</th></tr></thead>
      <tbody>{pedido.programacao_id ? programados.map((item) => <tr key={item.id}>
        <td>{item.data_alvo ?? "Total do período"}</td><td><strong>{item.produto_nome}</strong></td>
        <td>{item.volume_solicitado} {item.unidade}</td>
        <td>{item.previsao_saida == null ? "Não informada" : `${item.previsao_saida} ${item.unidade}`}</td>
        <td>{item.volume_confirmado == null ? "—" : `${item.volume_confirmado} ${item.unidade}`}</td>
      </tr>) : itens.map((item) => <tr key={item.produto_codigo}>
        <td>Não registrada no legado</td><td><strong>{item.produto_nome}</strong></td>
        <td>{item.volume_solicitado} {item.unidade}</td><td>{item.previsao_venda_d1} {item.unidade}</td>
        <td>{item.volume_confirmado == null ? "—" : `${item.volume_confirmado} ${item.unidade}`}</td>
      </tr>)}</tbody>
    </table></div>
    {justificativas.length > 0 && <div className="platform-card" style={{ marginTop: 16 }}>
      <h3>Justificativas de saída informadas pelo cliente</h3>
      <ul>{justificativas.map((item) => <li key={item.id}><strong>{item.data_alvo ?? "Total do período"} · {item.produto_nome}:</strong> {item.justificativa_saida_extraordinaria}</li>)}</ul>
    </div>}
    </section>
    {parecerResult.data && <section className="platform-card platform-section" aria-labelledby="titulo-parecer">
      <span className="platform-kicker">Apoio à decisão · uso interno</span><h2 id="titulo-parecer">Parecer da IA</h2>
      <strong>{rotuloParecer(parecerResult.data)}</strong><p>{parecerResult.data.resumo}</p>
      {Array.isArray(parecerResult.data.achados) && <ul>{parecerResult.data.achados.map((a, i) => <li key={i}><strong>{a.produto} · {a.data ?? "Período"}</strong> — {a.texto}{a.referenciaDias!=null && <p>Média diária de saída: {a.media??"indisponível"} m³ · Cobertura: {a.cobertura??"indisponível"} dias · Referência: {a.referenciaDias} dias</p>}<small> · Referências: {a.referencias.join(", ")}</small></li>)}</ul>}
      {parecerResult.data.modelo && <small>{parecerResult.data.modelo} · {parecerResult.data.politica} · {new Date(parecerResult.data.concluido_em).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})}</small>}
      {["aguardando","processando"].includes(parecerResult.data.estado) && <AtualizarParecer />}
      {["gestor","administrador"].includes(identity.papel) && ["recebido","em_analise"].includes(pedido.status) && ["concluido","indisponivel"].includes(parecerResult.data.estado) && <Reprocessar id={pedido.id}/>}
      <p>A decisão final cabe à equipe Enpulse.</p>
    </section>}
    <OperacaoDados pedidoId={pedido.id} clienteId={pedido.cliente_id} baseId={pedido.base_id}
      status={pedido.status} papel={identity.papel} produtos={produtos}
      snapshots={snapshots} checkpoints={checkpoints}
      notificacoes={notificacoes ?? []}
      limiteFrescorHoras={parametrosResult.data?.limite_frescor_horas ?? 24}
      hojeBrasil={hojeBrasil()} servidorAgoraMs={Date.now()} carregamentoErro={dadosErro} />
    {pedido.programacao_id ? <OperacaoProgramadaActions key={`${pedido.id}-${pedido.versao}`} pedidoId={pedido.id}
      versao={pedido.versao} status={pedido.status} papel={identity.papel}
      modo={pedido.modo_volume_aplicado ?? "por_data"}
      itens={programados.map((item) => ({ id: item.id, produtoCodigo: item.produto_codigo,
        produtoNome: item.produto_nome, dataAlvo: item.data_alvo,
        solicitado: String(item.volume_solicitado),
        previsaoSaida: item.previsao_saida == null ? null : String(item.previsao_saida),
          unidade: item.unidade }))} /> : <OperacaoActions key={`${pedido.id}-${pedido.versao}`} pedidoId={pedido.id}
        versao={pedido.versao} status={pedido.status} papel={identity.papel}
        itens={itens.map((item) => ({ codigo: item.produto_codigo, nome: item.produto_nome,
          solicitado: String(item.volume_solicitado), unidade: item.unidade }))} />}
    <section className="platform-section"><h2>Histórico</h2><div className="platform-card">
      {(eventos ?? []).length ? <ol>{eventos?.map((evento) => <li key={evento.id}><strong>{evento.tipo.replaceAll("_", " ")}</strong> · {new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: pedido.fuso_aplicado || "America/Sao_Paulo" }).format(new Date(evento.criado_em))}{evento.dados?.motivo_publico ? ` · ${evento.dados.motivo_publico}` : ""}</li>)}</ol> : <p>Nenhum evento registrado.</p>}
    </div></section>
  </main>;
}
