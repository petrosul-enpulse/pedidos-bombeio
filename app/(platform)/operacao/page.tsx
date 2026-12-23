import Link from "next/link";
import { redirect } from "next/navigation";
import { PLATFORM_SCHEMA, platformConfigured } from "@/lib/platform/config";
import { getRequestIdentity, getRequestUser } from "@/lib/platform/request-context";
import { AccessConflict } from "../access-conflict";
import { SetupPending } from "../setup-pending";
import { ExportButton } from "./export-button";
import { QueueFilters, RefreshQueueButton } from "./queue-controls";
import { IntentLink } from "./intent-link";

import { rotuloParecer, filtrosParecer } from "./parecer";
import { AtualizarParecer } from "./atualizar-parecer";

export const dynamic = "force-dynamic";

function nomeCliente(value: unknown) {
  const item = Array.isArray(value) ? value[0] : value;
  return item && typeof item === "object" && "razao_social" in item && typeof item.razao_social === "string"
    ? item.razao_social : "—";
}

export default async function OperacaoPage({ searchParams }: {
  searchParams: Promise<{ data?: string; base?: string; status?: string; produto?:string; parecer?: string; pagina?: string }>;
}) {
  if (!platformConfigured()) return <SetupPending />;
  const { supabase, user } = await getRequestUser();
  if (!user) redirect("/acesso?destino=operacao");
  let identity;
  try {
    identity = await getRequestIdentity();
  } catch {
    return <main className="platform-content"><p className="platform-error" role="alert">Não foi possível conferir seu acesso. Tente novamente.</p></main>;
  }
  if (identity?.kind === "conflict") return <AccessConflict />;
  if (identity?.kind !== "enpulse") return <main className="platform-content"><div className="platform-empty"><h1>Acesso à operação indisponível</h1><p>Seu e-mail ainda não está vinculado à equipe Enpulse.</p></div></main>;
  const integrante = { papel: identity.papel };
  const db = supabase.schema(PLATFORM_SCHEMA);

  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const datePart = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const hoje = `${datePart("year")}-${datePart("month")}-${datePart("day")}`;
  const params = await searchParams;
  const explicitData = typeof params.data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(params.data);
  let data = explicitData ? params.data! : hoje;
  if (!explicitData && typeof params.base === "string" && /^[0-9a-f-]{36}$/i.test(params.base)) {
    const { data: ciclo } = await db.rpc("programacao_atual", { p_base_id: params.base });
    if (ciclo?.situacao === "aberta" && typeof ciclo.dataOperacional === "string") data = ciclo.dataOperacional;
  }
  const status = ["recebido", "em_analise", "confirmado", "recusado"].includes(params.status ?? "") ? params.status! : "";
  const parecer = filtrosParecer.includes(params.parecer ?? "") ? params.parecer! : "";
  const produto = ["GAS_A","S10_A","S500_A"].includes(params.produto??"")?params.produto!:"";
  const pagina = Math.min(100, Math.max(1, Number.parseInt(params.pagina ?? "1", 10) || 1));
  const basesPromise = db.from("bases").select("id, nome").eq("ativo", true).order("nome");
  const loadQueue = (baseId: string) => {
    let fila = db.from("pedidos")
      .select("id, protocolo, cliente_id, base_id, data_operacional, data_envio_legado, origem_sistema, status, dentro_prazo, enviado_em, fuso_aplicado, versao, prod:pedido_itens(produto_codigo,volume_solicitado), ia:pareceres_ia(estado,recomendacao), cliente:clientes!pedidos_cliente_id_fkey(razao_social)", { count: "exact" })
      .eq("data_operacional", data).neq("status", "substituido");
    if(produto) fila=fila.eq("prod.produto_codigo",produto).gt("prod.volume_solicitado",0).not("prod","is",null);
    if (parecer) {
      fila = fila.not("ia", "is", null);
      fila = ["pre_aprovar","pre_reprovar","revisar"].includes(parecer) ? fila.eq("ia.recomendacao", parecer) : fila.eq("ia.estado", parecer);
    }
    if (baseId) fila = fila.eq("base_id", baseId);
    if (status) fila = fila.eq("status", status);
    return fila.order("enviado_em", { ascending: false }).range((pagina - 1) * 50, pagina * 50 - 1);
  };
  // Most visits have no base filter, so fetch bases and orders at the same time.
  const unfilteredQueue = params.base ? null : loadQueue("");
  const { data: bases, error: basesErro } = await basesPromise;
  if (basesErro) return <main className="platform-content"><p className="platform-error" role="alert">Não foi possível consultar as bases autorizadas.</p></main>;
  const base = (bases ?? []).some((item) => item.id === params.base) ? params.base! : "";
  const { data: pedidos, count: totalFiltrado, error: pedidosErro } = await (unfilteredQueue ?? loadQueue(base));
  if (pedidosErro) return <main className="platform-content"><p className="platform-error">Não foi possível consultar a fila de pedidos.</p></main>;
  const query = (overrides: Record<string, string>) => {
    const values = new URLSearchParams({ data, ...(base ? { base } : {}), ...(status ? { status } : {}), ...(parecer ? { parecer } : {}), ...(produto?{produto}:{}), ...overrides });
    for (const [key, value] of values) if (!value) values.delete(key);
    return `/operacao?${values.toString()}`;
  };

  return (
    <main className="platform-content">
      <div className="platform-page-heading"><div><span className="platform-kicker">Operação Enpulse · {integrante.papel}</span>
        <h1>Fila de pedidos</h1><p>Pedidos vigentes em {data}, nas bases que você pode consultar.</p></div>
        <div className="platform-heading-actions">
          <RefreshQueueButton />
        </div></div>
      {pedidos?.some(p => ["Aguardando", "Analisando"].includes(rotuloParecer(p.ia))) && <AtualizarParecer />}
      <QueueFilters key={`${data}|${base}|${status}|${parecer}|${produto}`} data={data} base={base} status={status} parecer={parecer} produto={produto} bases={bases ?? []} />
      <section className="platform-section" aria-labelledby="fila-title"><div className="platform-section-title"><h2 id="fila-title">Pedidos do dia</h2><div className="platform-heading-actions"><span className="platform-kicker">{totalFiltrado ?? 0} resultados</span>{produto ? <Link href={`/operacao/relatorios?inicio=${data}&fim=${data}&produto=${produto}&base=${base}&status=${status}`}>Relatório por produto</Link> : <ExportButton data={data} base={base} />}</div></div>
        {pedidos?.length ? <div className="platform-table-wrap"><table className="platform-table">
          <thead><tr><th>Protocolo</th><th>Cliente</th><th>Envio</th><th>Situação</th><th>Parecer da IA</th><th>Prazo</th><th></th></tr></thead>
          <tbody>{pedidos.map((pedido) => <tr key={pedido.id}>
            <td><strong>{pedido.protocolo}</strong>{pedido.origem_sistema === "legado" && <small style={{ display: "block" }}>Histórico legado · envio {pedido.data_envio_legado ?? pedido.data_operacional}</small>}</td><td>{nomeCliente(pedido.cliente)}</td>
            <td>{new Intl.DateTimeFormat("pt-BR", { timeZone: pedido.fuso_aplicado || "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(new Date(pedido.enviado_em))}<small style={{ display: "block" }}>{pedido.fuso_aplicado || "America/Sao_Paulo"}</small></td>
            <td><span className="platform-badge">{pedido.status.replaceAll("_", " ")}</span></td>
            <td>{rotuloParecer(pedido.ia)}</td>
            <td>{pedido.dentro_prazo ? "No prazo" : "Após o corte"}</td>
            <td><IntentLink href={`/operacao/pedidos/${pedido.id}`}>Abrir</IntentLink></td>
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
