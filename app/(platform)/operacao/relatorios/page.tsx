import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PLATFORM_SCHEMA, platformConfigured } from "@/lib/platform/config";
import { getRequestIdentity, getRequestUser } from "@/lib/platform/request-context";
import { loadReportPage, parseReportFilters, ReportError } from "@/lib/platform/reporting";
import { AccessConflict } from "../../access-conflict";
import { SetupPending } from "../../setup-pending";
import { RelatoriosView, type Report } from "./view";
import "./relatorios.css";

export const dynamic = "force-dynamic";

async function InitialReport({ params }: { params: Record<string, string | string[] | undefined> }) {
  const one = (value: string | string[] | undefined) => typeof value === "string" ? value : "";
  const query = new URLSearchParams();
  for (const key of ["inicio", "fim", "base", "status", "produto", "substituidos"] as const) {
    if (one(params[key])) query.set(key, one(params[key]));
  }
  try {
    const filters = parseReportFilters(query);
    const page = Number(one(params.pagina) || "1");
    const { supabase } = await getRequestUser();
    const report = await loadReportPage(supabase.schema(PLATFORM_SCHEMA), filters, page);
    return <RelatoriosView initial={{
      inicio: filters.inicio, fim: filters.fim, base: filters.baseId ?? "",
      produto:filters.produto??"", status: filters.status ?? "", substituidos: filters.incluirSubstituidos,
    }} initialReport={report as Report} />;
  } catch (error) {
    return <main className="platform-content"><div className="platform-error" role="alert">{error instanceof ReportError ? error.message : "Não foi possível carregar o relatório. Atualize a página."}</div></main>;
  }
}

export default async function RelatoriosPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!platformConfigured()) return <SetupPending />;
  const { user, error } = await getRequestUser();
  if (error || !user) redirect("/acesso?destino=operacao");
  const identity = await getRequestIdentity().catch(() => null);
  if (!identity) return <main className="platform-content"><p className="platform-error" role="alert">Não foi possível conferir seu acesso.</p></main>;
  if (identity.kind === "conflict") return <AccessConflict />;
  if (identity.kind !== "enpulse") return <main className="platform-content"><div className="platform-empty"><h1>Acesso restrito</h1><p>Relatórios são exclusivos da equipe Enpulse.</p></div></main>;
  const params = await searchParams;
  return <Suspense fallback={<main className="platform-content"><div className="platform-card report-loading" role="status">Carregando pedidos e decisões...</div></main>}><InitialReport params={params} /></Suspense>;
}
