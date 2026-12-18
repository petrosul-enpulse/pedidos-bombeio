import { notFound, redirect } from "next/navigation";
import { PLATFORM_SCHEMA, platformConfigured } from "@/lib/platform/config";
import { getRequestIdentity, getRequestUser } from "@/lib/platform/request-context";
import type { ProgramacaoAtual } from "@/lib/platform/programacao-view";
import { AccessConflict } from "../../access-conflict";
import { SetupPending } from "../../setup-pending";
import { PedidoForm, type ValoresIniciais } from "./pedido-form";
import "../programacao.css";

export const dynamic = "force-dynamic";

export default async function NovoPedidoPage({ searchParams }: {
  searchParams: Promise<{ substituir?: string; cliente?: string; base?: string }>;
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
  if (identity?.kind !== "cliente" || identity.solicitanteIds.length === 0) return <main className="platform-content"><p className="platform-error">Nenhum cliente autorizado para seu acesso.</p></main>;
  const db = supabase.schema(PLATFORM_SCHEMA);
  const { substituir, cliente: clienteEscolhido, base: baseEscolhida } = await searchParams;
  const { data: anterior } = substituir
    ? await db.from("pedidos").select("id, protocolo, cliente_id, base_id, programacao_id, status")
      .eq("id", substituir).maybeSingle()
    : { data: null };
  if (substituir && (!anterior || !anterior.programacao_id || anterior.status !== "recebido")) notFound();
  const idsVinculados = identity.solicitanteIds;
  if (!anterior && idsVinculados.length > 1 && !idsVinculados.includes(clienteEscolhido ?? "")) redirect("/cliente");
  const ids = anterior ? [anterior.cliente_id] : idsVinculados.length === 1 ? idsVinculados : [clienteEscolhido!];
  if (anterior && !idsVinculados.includes(anterior.cliente_id)) notFound();
  const [{ data: clientes }, { data: permissoes }, { data: bases },
    { data: produtos }, { data: produtosCliente, error: produtosClienteErro }] = await Promise.all([
    db.from("clientes").select("id, razao_social, cnpj").in("id", ids).eq("ativo", true),
    db.from("clientes_bases").select("cliente_id, base_id").in("cliente_id", ids).eq("ativo", true),
    anterior ? db.from("bases").select("id, nome, codigo").eq("id", anterior.base_id).eq("ativo", true)
      : db.from("bases").select("id, nome, codigo").eq("ativo", true),
    db.from("produtos").select("id, codigo, nome, unidade").eq("ativo", true).order("ordem"),
    db.from("clientes_produtos").select("cliente_id, produto_id")
      .eq("cliente_id", ids[0]).eq("ativo", true),
  ]);
  const idsPermitidos = new Set((produtosCliente ?? []).map((item) => item.produto_id));
  const produtosPermitidos = (produtos ?? []).filter((produto) => idsPermitidos.has(produto.id))
    .map(({ codigo, nome, unidade }) => ({ codigo, nome, unidade }));
  if (produtosClienteErro || !clientes?.length || !permissoes?.length ||
    !bases?.length || !produtosPermitidos.length) {
    return <main className="platform-content"><p className="platform-error">Cadastro operacional incompleto. Solicite à Enpulse a liberação do cliente e da base.</p></main>;
  }
  const { data: itensAnteriores } = anterior
    ? await db.from("pedido_itens_programados").select("produto_codigo,data_alvo,volume_solicitado,previsao_saida,justificativa_saida_extraordinaria").eq("pedido_id", anterior.id)
    : { data: null };
  const valoresIniciais: ValoresIniciais = Object.fromEntries((itensAnteriores ?? []).map((item) => [`${item.produto_codigo}|${item.data_alvo ?? "periodo"}`, {
    solicitado: String(item.volume_solicitado),
    previsao: item.previsao_saida == null ? "" : String(item.previsao_saida),
    justificativa: item.justificativa_saida_extraordinaria ?? "",
  }]));
  const firstBaseId = (() => {
    const allowed = (permissoes ?? []).filter((item) => item.cliente_id === clientes[0].id).map((item) => item.base_id);
    const selected = anterior?.base_id ?? baseEscolhida;
    return selected && allowed.includes(selected) ? selected : bases.find((base) => allowed.includes(base.id))?.id;
  })();
  const { data: initialProgramacao, error: programacaoError } = firstBaseId
    ? await db.rpc("programacao_atual", { p_base_id: firstBaseId })
    : { data: null, error: null };
  if (programacaoError) return <main className="platform-content"><p className="platform-error" role="alert">Não foi possível conferir a programação. Atualize a página.</p></main>;
  return <main className="platform-content"><div className="platform-page-heading"><div>
    <span className="platform-kicker">Portal do cliente · {anterior ? "reenvio" : "novo pedido"}</span><h1>{anterior ? "Reenviar pedido" : "Solicitar bombeio"}</h1>
    <p>Informe os volumes em m³ para a data operacional exibida. A janela e o horário oficial são conferidos novamente pelo banco no envio.</p>
  </div></div><PedidoForm clientes={clientes} bases={bases} permissoes={permissoes} produtos={produtosPermitidos}
    baseEscolhida={anterior?.base_id ?? baseEscolhida} anteriorId={anterior?.id}
    anteriorProtocolo={anterior?.protocolo} anteriorProgramacaoId={anterior?.programacao_id}
    valoresIniciais={valoresIniciais} initialProgramacao={initialProgramacao as ProgramacaoAtual | null} /></main>;
}
