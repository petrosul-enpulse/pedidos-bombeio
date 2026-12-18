import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PLATFORM_SCHEMA, platformConfigured } from "@/lib/platform/config";
import { getRequestIdentity, getRequestUser } from "@/lib/platform/request-context";
import { AccessConflict } from "../../access-conflict";
import { SetupPending } from "../../setup-pending";
import { ProgramacaoView } from "./view";
import type { ProgramacaoAtual } from "@/lib/platform/programacao-view";
import "./programacao.css";

export const dynamic = "force-dynamic";

type Base = { id: string; nome: string; fuso: string };
type Rule = { id: string; baseId: string; vigenciaDesde: string; horarioInicio: string; horarioFim: string; liberarProximoAposCorte: boolean };

async function InitialProgramacao({ bases, administrador, agoraIso }: { bases: Base[]; administrador: boolean; agoraIso: string }) {
  const baseId = bases[0]?.id;
  if (!baseId) return <ProgramacaoView bases={bases} administrador={administrador} agoraIso={agoraIso} initialProgramacao={null} initialRegras={[]} />;
  const { supabase } = await getRequestUser();
  const db = supabase.schema(PLATFORM_SCHEMA);
  const [programacao, regras] = await Promise.all([
    db.rpc("programacao_atual", { p_base_id: baseId }),
    administrador ? db.from("regras_operacionais").select("id,base_id,vigencia_desde,horario_inicio,horario_corte,liberar_proximo_apos_corte")
      .eq("base_id", baseId).order("vigencia_desde", { ascending: false }).limit(30)
      : Promise.resolve({ data: [] as { id: string; base_id: string; vigencia_desde: string; horario_inicio: string; horario_corte: string; liberar_proximo_apos_corte: boolean }[], error: null }),
  ]);
  if (programacao.error || regras.error) return <div className="platform-error" role="alert">Não foi possível carregar a programação. Atualize a página.</div>;
  const initialRegras: Rule[] = (regras.data ?? []).map((rule) => ({
    id: rule.id, baseId: rule.base_id, vigenciaDesde: rule.vigencia_desde,
    horarioInicio: rule.horario_inicio, horarioFim: rule.horario_corte,
    liberarProximoAposCorte: rule.liberar_proximo_apos_corte,
  }));
  return <ProgramacaoView bases={bases} administrador={administrador} agoraIso={agoraIso}
    initialProgramacao={programacao.data as ProgramacaoAtual | null} initialRegras={initialRegras} />;
}

export default async function ProgramacaoPage() {
  if (!platformConfigured()) return <SetupPending />;
  const { supabase, user } = await getRequestUser();
  if (!user) redirect("/acesso");
  const identity = await getRequestIdentity().catch(() => null);
  if (!identity) return <main className="platform-content"><div className="platform-error" role="alert">Não foi possível conferir seu acesso.</div></main>;
  if (identity.kind === "conflict") return <AccessConflict />;
  if (identity.kind !== "enpulse" || !["gestor", "administrador"].includes(identity.papel)) {
    return <main className="platform-content"><div className="platform-empty"><h1>Janela restrita</h1><p>A configuração da janela cabe à gestão da Enpulse.</p><Link className="platform-button" href="/operacao">Voltar à operação</Link></div></main>;
  }
  const { data: bases, error: baseError } = await supabase.schema(PLATFORM_SCHEMA)
    .from("bases").select("id,nome,fuso").eq("ativo", true).order("nome");
  if (baseError) return <main className="platform-content"><div className="platform-error" role="alert">Não foi possível carregar as bases autorizadas.</div></main>;
  return <main className="platform-content">
    <div className="platform-page-heading"><div><span className="platform-kicker">Operação Enpulse · parâmetros</span><h1>Janela de envio</h1><p>Defina quando os clientes podem enviar o pedido do dia. O ciclo é criado automaticamente.</p></div></div>
    <Suspense fallback={<div className="platform-card" role="status">Carregando ciclo e regras da base...</div>}>
      <InitialProgramacao bases={bases ?? []} administrador={identity.papel === "administrador"} agoraIso={new Date().toISOString()} />
    </Suspense>
  </main>;
}
