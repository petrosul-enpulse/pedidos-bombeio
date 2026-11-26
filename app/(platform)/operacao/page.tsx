import Link from "next/link";
import { redirect } from "next/navigation";
import { PLATFORM_SCHEMA, platformConfigured } from "@/lib/platform/config";
import { resolveIdentity } from "@/lib/platform/identity";
import { createPlatformServerClient } from "@/lib/platform/server";
import { AccessConflict } from "../access-conflict";
import { SetupPending } from "../setup-pending";
import { ExportButton } from "./export-button";

export const dynamic = "force-dynamic";

export default async function OperacaoPage({ searchParams }: {
  searchParams: Promise<{ data?: string; base?: string; status?: string; pagina?: string }>;
}) {
  if (!platformConfigured()) return <SetupPending />;
  const supabase = await createPlatformServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/acesso?destino=operacao");
  try {
    if ((await resolveIdentity(supabase, user.id)).kind === "conflict") return <AccessConflict />;
  } catch {
    return <main className="platform-content"><p className="platform-error" role="alert">Não foi possível conferir seu acesso. Tente novamente.</p></main>;
  }
  const db = supabase.schema(PLATFORM_SCHEMA);
  const { data: integrante, error: integranteErro } = await db.from("usuarios_enpulse")
    .select("papel").eq("user_id", user.id).eq("ativo", true).maybeSingle();
  if (integranteErro) return <main className="platform-content"><p className="platform-error">Não foi possível carregar seu papel de acesso.</p></main>;
  if (!integrante) return <main className="platform-content"><div className="platform-empty"><h1>Acesso à operação indisponível</h1><p>Seu e-mail ainda não está vinculado à equipe Enpulse.</p></div></main>;

  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const datePart = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const hoje = `${datePart("year")}-${datePart("month")}-${datePart("day")}`;
  const params = await searchParams;
  const data = typeof params.data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(params.data) ? params.data : hoje;
  const status = ["recebido", "em_analise", "confirmado", "recusado"].includes(params.status ?? "") ? params.status! : "";
  const pagina = Math.min(100, Math.max(1, Number.parseInt(params.pagina ?? "1", 10) || 1));
  const { data: bases } = await db.from("bases").select("id, nome").eq("ativo", true).order("nome");
  const base = (bases ?? []).some((item) => item.id === params.base) ? params.base! : "";
  const filtro = (opcoes?: { status?: string; tardio?: boolean }) => {
    let query = db.from("pedidos").select("id", { count: "exact", head: true })
      .eq("data_operacional", data).neq("status", "substituido");
    if (base) query = query.eq("base_id", base);
    if (opcoes?.status) query = query.eq("status", opcoes.status);
    if (opcoes?.tardio) query = query.eq("dentro_prazo", false);
    return query;
  };
  let fila = db.from("pedidos")
    .select("id, protocolo, cliente_id, base_id, data_operacional, data_envio_legado, origem_sistema, status, dentro_prazo, enviado_em, versao", { count: "exact" })
    .eq("data_operacional", data).neq("status", "substituido");
  if (base) fila = fila.eq("base_id", base);
  if (status) fila = fila.eq("status", status);
  const [{ data: pedidos, count: totalFiltrado, error: pedidosErro }, { count: total }, { count: tardios }, { count: confirmados }] = await Promise.all([
    fila.order("enviado_em", { ascending: false }).range((pagina - 1) * 50, pagina * 50 - 1),
    filtro(), filtro({ tardio: true }), filtro({ status: "confirmado" }),
  ]);
  if (pedidosErro) return <main className="platform-content"><p className="platform-error">Não foi possível consultar a fila de pedidos.</p></main>;
  const clienteIds = [...new Set((pedidos ?? []).map((p) => p.cliente_id))];
  const { data: clientes } = clienteIds.length
    ? await db.from("clientes").select("id, razao_social").in("id", clienteIds)
    : { data: [] as { id: string; razao_social: string }[] };
  const nomePorId = new Map((clientes ?? []).map((c) => [c.id, c.razao_social]));
  let programacoesQuery = db.from("programacoes")
    .select("id,base_id,data_envio,janela_fim,fuso")
    .eq("data_envio", data).eq("estado", "publicada");
  if (base) programacoesQuery = programacoesQuery.eq("base_id", base);
  const { data: programacoes, error: programacoesErro } = await programacoesQuery;
  const idsProgramacoes = (programacoes ?? []).map((item) => item.id);
  const basesProgramadas = [...new Set((programacoes ?? []).map((item) => item.base_id))];
  const [vinculosResult, pedidosProgramadosResult] = idsProgramacoes.length
    ? await Promise.all([
      db.from("clientes_bases").select("cliente_id,base_id")
        .in("base_id", basesProgramadas).eq("ativo", true),
      db.from("pedidos").select("cliente_id,programacao_id")
        .in("programacao_id", idsProgramacoes).neq("status", "substituido"),
    ])
    : [{ data: [], error: null }, { data: [], error: null }];
  const clientesVinculados = [...new Set((vinculosResult.data ?? []).map((item) => item.cliente_id))];
  const { data: clientesProgramados, error: clientesProgramadosErro } = clientesVinculados.length
    ? await db.from("clientes").select("id,razao_social,ativo")
      .in("id", clientesVinculados).eq("ativo", true)
    : { data: [], error: null };
  const nomeClienteProgramado = new Map((clientesProgramados ?? []).map((item) => [item.id, item.razao_social]));
  const pedidosPresentes = new Set((pedidosProgramadosResult.data ?? [])
    .map((item) => `${item.programacao_id}:${item.cliente_id}`));
  const nomesBases = new Map((bases ?? []).map((item) => [item.id, item.nome]));
  const ausentes = (programacoes ?? []).flatMap((programacao) =>
    (vinculosResult.data ?? [])
      .filter((vinculo) => vinculo.base_id === programacao.base_id &&
        nomeClienteProgramado.has(vinculo.cliente_id) &&
        !pedidosPresentes.has(`${programacao.id}:${vinculo.cliente_id}`))
      .map((vinculo) => ({
        key: `${programacao.id}:${vinculo.cliente_id}`,
        cliente: nomeClienteProgramado.get(vinculo.cliente_id) ?? "Distribuidora",
        base: nomesBases.get(programacao.base_id) ?? "Base",
      })));
  const ausentesErro = Boolean(programacoesErro || vinculosResult.error ||
    pedidosProgramadosResult.error || clientesProgramadosErro);
  const query = (overrides: Record<string, string>) => {
    const values = new URLSearchParams({ data, ...(base ? { base } : {}), ...(status ? { status } : {}), ...overrides });
    for (const [key, value] of values) if (!value) values.delete(key);
    return `/operacao?${values.toString()}`;
  };

  return (
    <main className="platform-content">
      <div className="platform-page-heading"><div><span className="platform-kicker">Operação Enpulse · {integrante.papel}</span>
        <h1>Fila de bombeio</h1><p>Pedidos vigentes em {data}. Em registros legados, a data filtrada corresponde ao envio original. Os indicadores e a lista respeitam seu acesso às bases autorizadas.</p></div>
        <div className="platform-heading-actions">
          {["gestor", "administrador"].includes(integrante.papel) && <Link className="platform-button platform-button-secondary" href="/operacao/programacao">Programação</Link>}
          <Link className="platform-button platform-button-secondary" href="/operacao/relatorios">Relatórios</Link>
          {integrante.papel === "administrador" && <Link className="platform-button platform-button-secondary" href="/operacao/administracao">Administrar acessos</Link>}
          <Link className="platform-button platform-button-secondary" href={query({})}>Atualizar fila</Link>
        </div></div>
      <form className="platform-card platform-filter-form" method="get" action="/operacao">
        <div className="platform-field"><label htmlFor="filtro-data">Data operacional</label><input id="filtro-data" name="data" type="date" defaultValue={data} /></div>
        <div className="platform-field"><label htmlFor="filtro-base">Base</label><select id="filtro-base" name="base" defaultValue={base}><option value="">Todas as bases autorizadas</option>{(bases ?? []).map((item) => <option key={item.id} value={item.id}>{item.nome}</option>)}</select></div>
        <div className="platform-field"><label htmlFor="filtro-status">Situação</label><select id="filtro-status" name="status" defaultValue={status}><option value="">Todas</option>{["recebido", "em_analise", "confirmado", "recusado"].map((item) => <option key={item} value={item}>{item.replaceAll("_", " ")}</option>)}</select></div>
        <button className="platform-button" type="submit">Aplicar filtros</button>
      </form>
      <div className="platform-grid">
        <div className="platform-card platform-stat"><span className="platform-kicker">Pedidos vigentes</span><strong>{total ?? 0}</strong><small>Na data e base selecionadas</small></div>
        <div className="platform-card platform-stat"><span className="platform-kicker">Após o corte</span><strong>{tardios ?? 0}</strong><small>Exigem atenção operacional</small></div>
        <div className="platform-card platform-stat"><span className="platform-kicker">Confirmados</span><strong>{confirmados ?? 0}</strong><small>Concluídos na seleção</small></div>
      </div>
      <section className="platform-section" aria-labelledby="ausentes-title">
        <div className="platform-section-title"><div><span className="platform-kicker">Cobertura do ciclo</span><h2 id="ausentes-title">Distribuidoras sem pedido</h2></div>
          <span className="platform-badge platform-badge-late">{ausentes.length} ausência(s)</span></div>
        {ausentesErro ? <p className="platform-error" role="alert">Não foi possível conferir a cobertura da programação.</p>
          : !programacoes?.length ? <div className="platform-card"><p>Não há programação publicada para esta data nas bases autorizadas.</p></div>
            : ausentes.length ? <div className="platform-table-wrap"><table className="platform-table"><thead><tr><th>Distribuidora</th><th>Base</th><th>Situação</th></tr></thead>
              <tbody>{ausentes.map((item) => <tr key={item.key}><td><strong>{item.cliente}</strong></td><td>{item.base}</td><td>Sem pedido vigente</td></tr>)}</tbody></table></div>
              : <div className="platform-card"><p>Todas as distribuidoras ativas das programações selecionadas enviaram pedido.</p></div>}
      </section>
      <section className="platform-section" aria-labelledby="fila-title"><div className="platform-section-title"><h2 id="fila-title">Pedidos do dia</h2><div className="platform-heading-actions"><span className="platform-kicker">{totalFiltrado ?? 0} resultados</span><ExportButton data={data} base={base} /></div></div>
        {pedidos?.length ? <div className="platform-table-wrap"><table className="platform-table">
          <thead><tr><th>Protocolo</th><th>Cliente</th><th>Envio</th><th>Situação</th><th>Prazo</th><th></th></tr></thead>
          <tbody>{pedidos.map((pedido) => <tr key={pedido.id}>
            <td><strong>{pedido.protocolo}</strong>{pedido.origem_sistema === "legado" && <small style={{ display: "block" }}>Histórico legado · envio {pedido.data_envio_legado ?? pedido.data_operacional}</small>}</td><td>{nomePorId.get(pedido.cliente_id) ?? "—"}</td>
            <td>{new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(new Date(pedido.enviado_em))}</td>
            <td><span className="platform-badge">{pedido.status.replaceAll("_", " ")}</span></td>
            <td>{pedido.dentro_prazo ? "No prazo" : "Após o corte"}</td>
            <td><Link href={`/operacao/pedidos/${pedido.id}`}>Abrir</Link></td>
          </tr>)}</tbody>
        </table></div> : <div className="platform-card"><p>Nenhum pedido para o dia nas bases que você pode consultar.</p></div>}
        {(totalFiltrado ?? 0) > 50 && <nav className="platform-pagination" aria-label="Páginas da fila">
          {pagina > 1 && <Link href={query({ pagina: String(pagina - 1) })}>← Anterior</Link>}
          <span>Página {pagina} de {Math.ceil((totalFiltrado ?? 0) / 50)}</span>
          {pagina * 50 < (totalFiltrado ?? 0) && <Link href={query({ pagina: String(pagina + 1) })}>Próxima →</Link>}
        </nav>}
      </section>
    </main>
  );
}
