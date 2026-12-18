import Link from "next/link";
import { redirect } from "next/navigation";
import { PLATFORM_SCHEMA, platformConfigured } from "@/lib/platform/config";
import { getRequestIdentity, getRequestUser } from "@/lib/platform/request-context";
import { dataCurta } from "@/lib/platform/programacao-view";
import type { ProgramacaoAtual } from "@/lib/platform/programacao-view";
import { AccessConflict } from "../access-conflict";
import { SetupPending } from "../setup-pending";
import { ProgramacaoStatus } from "./programacao-status";
import "./programacao.css";

export const dynamic = "force-dynamic";
const PEDIDOS_POR_PAGINA = 20;

export default async function ClientePage({ searchParams }: {
  searchParams: Promise<{ cliente?: string; pagina?: string }>;
}) {
  if (!platformConfigured()) return <SetupPending />;
  const { supabase, user } = await getRequestUser();
  if (!user) redirect("/acesso?destino=cliente");

  let identity;
  try {
    identity = await getRequestIdentity();
  } catch {
    return <main className="platform-content"><p className="platform-error" role="alert">Não foi possível conferir seu acesso. Tente novamente.</p></main>;
  }
  if (identity?.kind === "conflict") return <AccessConflict />;
  if (identity?.kind !== "cliente") return <main className="platform-content"><div className="platform-empty"><h1>Seu acesso ainda não tem um cliente</h1><p>Peça à Enpulse para vincular seu e-mail à empresa autorizada.</p></div></main>;

  const db = supabase.schema(PLATFORM_SCHEMA);
  const idsVinculados = identity.clienteIds;
  const { data: clientesAtivos, error: clientesAtivosErro } = await db.from("clientes")
    .select("id,razao_social,cnpj").in("id", idsVinculados).eq("ativo", true).order("razao_social");
  if (clientesAtivosErro) return <main className="platform-content"><p className="platform-error">Não foi possível conferir suas empresas.</p></main>;
  const clienteIds = (clientesAtivos ?? []).map((cliente) => cliente.id);
  if (clienteIds.length === 0) return <main className="platform-content"><div className="platform-empty"><h1>Acesso suspenso</h1><p>Contate a Enpulse para revisar seu cadastro.</p></div></main>;

  const { cliente: escolhido, pagina: paginaInformada } = await searchParams;
  const clienteAtivo = clienteIds.length === 1 ? clienteIds[0] : clienteIds.includes(escolhido ?? "") ? escolhido! : null;
  if (!clienteAtivo) {
    return <main className="platform-content"><div className="platform-page-heading"><div>
      <span className="platform-kicker">Portal do cliente</span><h1>Qual empresa você representa?</h1>
      <p>Escolha a distribuidora antes de consultar ou solicitar bombeio.</p>
    </div></div><div className="platform-grid">{(clientesAtivos ?? []).map((opcao) =>
      <Link className="platform-card" key={opcao.id} href={`/cliente?cliente=${encodeURIComponent(opcao.id)}`}>
        <strong>{opcao.razao_social}</strong><p>CNPJ {opcao.cnpj}</p><span>Entrar nesta empresa →</span>
      </Link>)}</div></main>;
  }
  const podeSolicitar = identity.solicitanteIds.includes(clienteAtivo);
  const paginaNumerica = Number(paginaInformada ?? "1");
  const pagina = Number.isSafeInteger(paginaNumerica) && paginaNumerica > 0 && paginaNumerica <= 100_000
    ? paginaNumerica : 1;
  const inicio = (pagina - 1) * PEDIDOS_POR_PAGINA;
  const [{ count: totalPedidos, error: totalErro },
    { count: emAcompanhamento, error: acompanhamentoErro }] = await Promise.all([
    db.from("pedidos").select("id", { count: "exact", head: true }).eq("cliente_id", clienteAtivo),
    db.from("pedidos").select("id", { count: "exact", head: true })
      .eq("cliente_id", clienteAtivo).in("status", ["recebido", "em_analise"]),
  ]);
  if (totalErro || acompanhamentoErro) return <main className="platform-content"><p className="platform-error" role="alert">Não foi possível carregar o histórico de pedidos. Tente novamente.</p></main>;
  const totalPaginas = Math.max(1, Math.ceil((totalPedidos ?? 0) / PEDIDOS_POR_PAGINA));
  if (pagina > totalPaginas) redirect(`/cliente?cliente=${encodeURIComponent(clienteAtivo)}&pagina=${totalPaginas}`);
  const linkPagina = (numero: number) => `/cliente?cliente=${encodeURIComponent(clienteAtivo)}&pagina=${numero}`;

  const [{ data: clientes }, { data: pedidos, error: pedidosErro },
    { data: permissoes }, { data: bases }] = await Promise.all([
    db.from("clientes").select("id, razao_social, cnpj").eq("id", clienteAtivo).order("razao_social"),
    db.from("pedidos").select("id, protocolo, cliente_id, programacao_id, data_operacional, data_envio_legado, origem_sistema, status, dentro_prazo, enviado_em")
      .eq("cliente_id", clienteAtivo).order("enviado_em", { ascending: false })
      .order("id", { ascending: false }).range(inicio, inicio + PEDIDOS_POR_PAGINA - 1),
    db.from("clientes_bases").select("base_id").eq("cliente_id", clienteAtivo).eq("ativo", true),
    db.from("bases").select("id,nome").eq("ativo", true).order("nome"),
  ]);
  if (pedidosErro) return <main className="platform-content"><p className="platform-error" role="alert">Não foi possível carregar o histórico de pedidos. Tente novamente.</p></main>;
  const nomePorId = new Map((clientes ?? []).map((c) => [c.id, c.razao_social]));
  const basesPermitidas = (bases ?? []).filter((base) => (permissoes ?? []).some((item) => item.base_id === base.id));
  const { data: initialProgramacao, error: programacaoError } = basesPermitidas[0]
    ? await db.rpc("programacao_atual", { p_base_id: basesPermitidas[0].id })
    : { data: null, error: null };
  if (programacaoError) return <main className="platform-content"><p className="platform-error" role="alert">Não foi possível conferir a programação. Atualize a página.</p></main>;
  const programacaoIds = [...new Set((pedidos ?? []).map((pedido) => pedido.programacao_id).filter((id): id is string => Boolean(id)))];
  const { data: datasProgramadas } = programacaoIds.length
    ? await db.from("programacao_datas").select("programacao_id,data_alvo").in("programacao_id", programacaoIds).order("data_alvo")
    : { data: [] as { programacao_id: string; data_alvo: string }[] };
  const datasPorProgramacao = new Map(programacaoIds.map((id) => [id,
    (datasProgramadas ?? []).filter((item) => item.programacao_id === id).map((item) => dataCurta(item.data_alvo)).join(" · "),
  ]));

  return (
    <main className="platform-content">
      <div className="platform-page-heading">
        <div><span className="platform-kicker">Portal do cliente</span><h1>Seus pedidos de bombeio</h1>
          <p>Consulte o histórico da sua empresa e envie pedidos nas programações publicadas, com protocolo e horário oficial.</p></div>
        <div className="platform-heading-actions">
          {clienteIds.length > 1 && <Link className="platform-button platform-button-secondary" href="/cliente">Trocar empresa</Link>}
          {podeSolicitar && <Link className="platform-button" href="#programacao-ativa-title">Ver programação</Link>}
        </div>
      </div>
      <ProgramacaoStatus bases={basesPermitidas} clienteId={clienteAtivo} podeSolicitar={podeSolicitar} initialProgramacao={initialProgramacao as ProgramacaoAtual | null} />
      <div className="platform-grid">
        <div className="platform-card platform-stat"><span className="platform-kicker">Clientes vinculados</span><strong>{clienteIds.length}</strong><small>Empresas que você pode representar</small></div>
        <div className="platform-card platform-stat"><span className="platform-kicker">Pedidos registrados</span><strong>{totalPedidos ?? 0}</strong><small>Histórico da empresa selecionada</small></div>
        <div className="platform-card platform-stat"><span className="platform-kicker">Em acompanhamento</span><strong>{emAcompanhamento ?? 0}</strong><small>Aguardando conclusão da Enpulse</small></div>
      </div>
      <section className="platform-section" aria-labelledby="historico-title">
        <div className="platform-section-title"><h2 id="historico-title">Histórico de pedidos</h2><span className="platform-kicker">{totalPedidos ?? 0} registros</span></div>
        {pedidos?.length ? (
          <div className="platform-table-wrap"><table className="platform-table">
            <thead><tr><th>Protocolo</th><th>Cliente</th><th>Datas atendidas</th><th>Situação</th><th>Prazo</th></tr></thead>
            <tbody>{pedidos.map((pedido) => <tr key={pedido.id}>
              <td><Link href={`/cliente/pedidos/${pedido.id}`}><strong>{pedido.protocolo}</strong></Link></td><td>{nomePorId.get(pedido.cliente_id) ?? "—"}</td>
              <td>{pedido.programacao_id ? datasPorProgramacao.get(pedido.programacao_id) ?? "—" : pedido.origem_sistema === "legado" ? `Envio legado ${pedido.data_envio_legado ?? pedido.data_operacional}` : pedido.data_operacional}</td><td><span className="platform-badge">{pedido.status.replaceAll("_", " ")}</span></td>
              <td><span className={pedido.dentro_prazo ? "platform-badge" : "platform-badge platform-badge-late"}>{pedido.dentro_prazo ? "No prazo" : "Após o corte"}</span></td>
            </tr>)}</tbody>
          </table></div>
        ) : <div className="platform-card"><p>Você ainda não tem pedidos registrados nesta plataforma.</p></div>}
        {totalPaginas > 1 && <nav className="platform-pagination" aria-label="Páginas do histórico de pedidos">
          {pagina > 1 && <Link href={linkPagina(pagina - 1)}>← Anterior</Link>}
          <span>Página {pagina} de {totalPaginas}</span>
          {pagina < totalPaginas && <Link href={linkPagina(pagina + 1)}>Próxima →</Link>}
        </nav>}
      </section>
    </main>
  );
}
