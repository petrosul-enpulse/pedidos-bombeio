import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PLATFORM_SCHEMA, platformConfigured } from "@/lib/platform/config";
import { loadAdminOverview } from "@/lib/platform/admin-overview";
import { getRequestIdentity, getRequestUser } from "@/lib/platform/request-context";
import { AccessConflict } from "../../access-conflict";
import { SetupPending } from "../../setup-pending";
import { AdministracaoView, type Overview } from "./view";
import "./administracao.css";

export const dynamic = "force-dynamic";

async function InitialOverview() {
  const { supabase } = await getRequestUser();
  try {
    const data = await loadAdminOverview(supabase.schema(PLATFORM_SCHEMA));
    return <AdministracaoView initialData={data as Overview} />;
  } catch {
    return <main className="platform-content"><div className="platform-error" role="alert">Não foi possível carregar os cadastros. Atualize a página.</div></main>;
  }
}

export default async function AdministracaoPage() {
  if (!platformConfigured()) return <SetupPending />;

  const { user, error: authError } = await getRequestUser();
  if (authError || !user) redirect("/acesso");

  let identity;
  try {
    identity = await getRequestIdentity();
  } catch {
    return <main className="platform-content"><div className="platform-error" role="alert">Não foi possível conferir seu acesso. Tente novamente mais tarde.</div></main>;
  }
  if (identity?.kind === "conflict") return <AccessConflict />;
  if (identity?.kind !== "enpulse") redirect("/acesso");

  if (identity.papel !== "administrador") {
    return <main className="platform-content"><div className="platform-empty">
      <span className="platform-kicker">Acesso restrito</span>
      <h1>Administração indisponível</h1>
      <p>Somente administradores ativos da Enpulse podem gerenciar contas e distribuidoras.</p>
      <Link className="platform-button" href="/operacao">Voltar à operação</Link>
    </div></main>;
  }

  return <Suspense fallback={<main className="platform-content"><div className="platform-card adm-loading" role="status">Carregando cadastros e permissões...</div></main>}><InitialOverview /></Suspense>;
}
