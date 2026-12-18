import { redirect } from "next/navigation";
import { platformConfigured } from "@/lib/platform/config";
import { getRequestIdentity, getRequestUser } from "@/lib/platform/request-context";
import { AccessConflict } from "../../access-conflict";
import { SetupPending } from "../../setup-pending";
import { RelatoriosView } from "./view";
import "./relatorios.css";

export const dynamic = "force-dynamic";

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
  const one = (value: string | string[] | undefined) => typeof value === "string" ? value : "";
  return <RelatoriosView initial={{
    inicio: one(params.inicio), fim: one(params.fim), base: one(params.base),
    status: one(params.status), substituidos: one(params.substituidos) === "1",
  }} />;
}
