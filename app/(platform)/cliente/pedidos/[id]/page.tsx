import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PLATFORM_SCHEMA, platformConfigured } from "@/lib/platform/config";
import { getRequestIdentity, getRequestUser } from "@/lib/platform/request-context";
import { dataCurta } from "@/lib/platform/programacao-view";
import { AccessConflict } from "../../../access-conflict";
import { SetupPending } from "../../../setup-pending";

export const dynamic = "force-dynamic";

const formatarData = (value: string, fuso: string) => new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short", timeStyle: "short", timeZone: fuso,
}).format(new Date(value));

export default async function PedidoClientePage({ params }: { params: Promise<{ id: string }> }) {
  if (!platformConfigured()) return <SetupPending />;
  const { id } = await params;
  const { supabase, user } = await getRequestUser();
  if (!user) redirect("/acesso?destino=cliente");
  const identity = await getRequestIdentity().catch(() => null);
  if (!identity) {
    return <main className="platform-content"><p className="platform-error" role="alert">Não foi possível conferir seu acesso. Tente novamente.</p></main>;
  }
  if (identity.kind === "conflict") return <AccessConflict />;
  if (identity.kind !== "cliente") notFound();
  const db = supabase.schema(PLATFORM_SCHEMA);
  const { data: pedido } = await db.from("pedidos").select(
    "id, protocolo, cliente_id, base_id, programacao_id, modo_volume_aplicado, data_operacional, data_envio_legado, origem_sistema, status, enviado_em, dentro_prazo, corte_aplicado, fuso_aplicado, pedido_substituido_id",
  ).eq("id", id).maybeSingle();
  if (!pedido) notFound();
  if (!identity.clienteIds.includes(pedido.cliente_id)) notFound();
  const fusoPedido = pedido.fuso_aplicado || "America/Sao_Paulo";

  const [{ data: cliente }, { data: base }, { data: itens }, { data: itensLegados }, { data: eventos }, { data: novo }] = await Promise.all([
    db.from("clientes").select("razao_social, cnpj").eq("id", pedido.cliente_id).maybeSingle(),
    db.from("bases").select("nome").eq("id", pedido.base_id).maybeSingle(),
    db.from("pedido_itens_programados").select("produto_codigo,data_alvo,volume_solicitado,previsao_saida,justificativa_saida_extraordinaria,volume_confirmado,motivo_ajuste").eq("pedido_id", id).order("data_alvo").order("produto_codigo"),
    db.from("pedido_itens").select("produto_codigo, produto_nome, unidade, volume_solicitado, previsao_venda_d1, volume_confirmado, motivo_ajuste").eq("pedido_id", id).order("produto_codigo"),
    db.from("pedido_eventos").select("id, tipo, criado_em, dados").eq("pedido_id", id).order("criado_em"),
    db.from("pedidos").select("id, protocolo").eq("pedido_substituido_id", id).limit(1).maybeSingle(),
  ]);
  const produtos = await db.from("produtos").select("codigo,nome,unidade");
  const produtoPorCodigo = new Map((produtos.data ?? []).map((produto) => [produto.codigo, produto]));
  const linhas = (itens?.length ? itens : (itensLegados ?? []).map((item) => ({
    ...item, data_alvo: null, previsao_saida: item.previsao_venda_d1,
    justificativa_saida_extraordinaria: null,
  }))).map((item) => ({
    ...item,
    nome: produtoPorCodigo.get(item.produto_codigo)?.nome ?? ("produto_nome" in item ? String(item.produto_nome) : item.produto_codigo),
    unidade: produtoPorCodigo.get(item.produto_codigo)?.unidade ?? ("unidade" in item ? String(item.unidade) : "m³"),
  }));
  const justificativas = linhas.filter((item) => item.justificativa_saida_extraordinaria?.trim());

  return <main className="platform-content">
    <div className="platform-page-heading"><div><Link href="/cliente">← Voltar aos pedidos</Link>
      <span className="platform-kicker" style={{ display: "block", marginTop: 20 }}>Acompanhamento do cliente</span>
      <h1>{pedido.protocolo}</h1><p>{cliente?.razao_social ?? "Cliente"} · {base?.nome ?? "Base"} · {pedido.origem_sistema === "legado"
        ? `Envio legado em ${pedido.data_envio_legado ?? pedido.data_operacional}; data alvo original não registrada`
        : pedido.data_operacional}</p></div>
      {pedido.status === "recebido" && pedido.programacao_id && <Link className="platform-button platform-button-secondary" href={`/cliente/novo?substituir=${pedido.id}`}>Reenviar pedido</Link>}
    </div>
    <div className="platform-grid">
      <div className="platform-card platform-stat"><span className="platform-kicker">Situação</span><strong style={{ fontSize: 22, textTransform: "capitalize" }}>{pedido.status.replaceAll("_", " ")}</strong></div>
      <div className="platform-card platform-stat"><span className="platform-kicker">Prazo</span><strong style={{ fontSize: 22 }}>{pedido.dentro_prazo ? "No prazo" : "Após o corte"}</strong><small>Corte {pedido.corte_aplicado} · {pedido.fuso_aplicado}</small></div>
      <div className="platform-card platform-stat"><span className="platform-kicker">Envio oficial</span><strong style={{ fontSize: 22 }}>{formatarData(pedido.enviado_em, fusoPedido)}</strong><small>{fusoPedido}</small></div>
    </div>
    {(pedido.pedido_substituido_id || novo) && <section className="platform-card platform-section"><h2>Versões do pedido</h2>
      {pedido.pedido_substituido_id && <p>Este pedido substitui <Link href={`/cliente/pedidos/${pedido.pedido_substituido_id}`}>o protocolo anterior</Link>.</p>}
      {novo && <p>Este pedido foi substituído por <Link href={`/cliente/pedidos/${novo.id}`}>{novo.protocolo}</Link>.</p>}
    </section>}
    <section className="platform-section"><h2>Volumes em m³</h2><p>Solicitado e decidido são registros distintos. {pedido.modo_volume_aplicado === "total_periodo" ? "Os valores cobrem o período completo." : pedido.modo_volume_aplicado === "por_data" ? "Os valores estão separados por data." : pedido.origem_sistema === "legado" ? "Histórico importado sem data alvo registrada." : "Pedido anterior à programação por data."}</p><div className="platform-table-wrap"><table className="platform-table">
      <thead><tr><th>Data</th><th>Produto</th><th>Solicitado</th><th>Previsão de saída</th><th>Decidido</th><th>Motivo comunicável</th></tr></thead>
      <tbody>{linhas.map((item) => <tr key={`${item.produto_codigo}-${item.data_alvo ?? "periodo"}`}>
        <td>{item.data_alvo ? dataCurta(item.data_alvo) : pedido.programacao_id ? "Período" : pedido.origem_sistema === "legado" ? "Não registrada" : dataCurta(pedido.data_operacional)}</td>
        <td><strong>{item.nome}</strong></td>
        <td>{item.volume_solicitado} {item.unidade}</td>
        <td>{item.previsao_saida == null ? "Não informada" : `${item.previsao_saida} ${item.unidade}`}</td>
        <td>{item.volume_confirmado == null ? "Aguardando análise" : `${item.volume_confirmado} ${item.unidade}`}</td>
        <td>{item.motivo_ajuste ?? "—"}</td>
      </tr>)}</tbody>
    </table></div>
    {justificativas.length > 0 && <div className="platform-card" style={{ marginTop: 16 }}>
      <h3>Justificativas de saída informadas no pedido</h3>
      <ul>{justificativas.map((item) => <li key={`${item.produto_codigo}-${item.data_alvo ?? "periodo"}`}>
        <strong>{item.data_alvo ? dataCurta(item.data_alvo) : "Total do período"} · {item.nome}:</strong> {item.justificativa_saida_extraordinaria}
      </li>)}</ul>
    </div>}
    </section>
    <section className="platform-section"><h2>Histórico</h2><div className="platform-card">
      {(eventos ?? []).length ? <ol>{eventos?.map((evento) => <li key={evento.id}>
        <strong>{evento.tipo.replaceAll("_", " ")}</strong> · {formatarData(evento.criado_em, fusoPedido)}
        {typeof evento.dados?.motivo_publico === "string" ? ` · ${evento.dados.motivo_publico}` : ""}
      </li>)}</ol> : <p>Nenhum evento registrado.</p>}
    </div></section>
  </main>;
}
