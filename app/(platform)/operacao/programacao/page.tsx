import Link from "next/link";
import { redirect } from "next/navigation";
import { PLATFORM_SCHEMA, platformConfigured } from "@/lib/platform/config";
import { resolveIdentity } from "@/lib/platform/identity";
import { createPlatformServerClient } from "@/lib/platform/server";
import { AccessConflict } from "../../access-conflict";
import { SetupPending } from "../../setup-pending";
import { ProgramacaoView } from "./view";
import "./programacao.css";

export const dynamic = "force-dynamic";

export default async function ProgramacaoPage() {
  if (!platformConfigured()) return <SetupPending />;
  const supabase = await createPlatformServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/acesso");
  const identity = await resolveIdentity(supabase, user.id).catch(() => null);
  if (!identity) return <main className="platform-content"><div className="platform-error" role="alert">Não foi possível conferir seu acesso.</div></main>;
  if (identity.kind === "conflict") return <AccessConflict />;
  if (identity.kind !== "enpulse" || !["gestor", "administrador"].includes(identity.papel)) {
    return <main className="platform-content"><div className="platform-empty"><h1>Programação restrita</h1><p>A publicação de janelas cabe à gestão da Enpulse.</p><Link className="platform-button" href="/operacao">Voltar à operação</Link></div></main>;
  }
  if (identity.papel === "administrador") {
    const { data: assurance, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error) return <main className="platform-content"><div className="platform-error" role="alert">Não foi possível conferir o segundo fator.</div></main>;
    if (assurance.currentLevel !== "aal2") redirect("/acesso/mfa?next=/operacao/programacao");
  }
  const { data: bases, error: baseError } = await supabase.schema(PLATFORM_SCHEMA)
    .from("bases").select("id,nome,fuso").eq("ativo", true).order("nome");
  if (baseError) return <main className="platform-content"><div className="platform-error" role="alert">Não foi possível carregar as bases autorizadas.</div></main>;
  return <main className="platform-content">
    <div className="platform-page-heading"><div><span className="platform-kicker">Operação Enpulse · planejamento</span><h1>Programação de bombeio</h1><p>Publique datas e janela antes do envio dos clientes. Cada ciclo congela a regra aplicada para auditoria.</p></div><Link className="platform-button platform-button-secondary" href="/operacao">Voltar à fila</Link></div>
    <ProgramacaoView bases={bases ?? []} administrador={identity.papel === "administrador"} agoraIso={new Date().toISOString()} />
  </main>;
}
