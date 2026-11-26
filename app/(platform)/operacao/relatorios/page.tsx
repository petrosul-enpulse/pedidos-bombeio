import { redirect } from "next/navigation";
import { platformConfigured } from "@/lib/platform/config";
import { resolveIdentity } from "@/lib/platform/identity";
import { createPlatformServerClient } from "@/lib/platform/server";
import { AccessConflict } from "../../access-conflict";
import { SetupPending } from "../../setup-pending";
import { RelatoriosView } from "./view";
import "./relatorios.css";

export const dynamic = "force-dynamic";

export default async function RelatoriosPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!platformConfigured()) return <SetupPending />;
  const supabase = await createPlatformServerClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) redirect("/acesso?destino=operacao");
  const identity = await resolveIdentity(supabase, user.id).catch(() => null);
  if (!identity) return <main className="platform-content"><p className="platform-error" role="alert">Não foi possível conferir seu acesso.</p></main>;
  if (identity.kind === "conflict") return <AccessConflict />;
  if (identity.kind !== "enpulse") return <main className="platform-content"><div className="platform-empty"><h1>Acesso restrito</h1><p>Relatórios são exclusivos da equipe Enpulse.</p></div></main>;
  if (identity.papel === "administrador") {
    const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (data?.currentLevel !== "aal2") redirect("/acesso/mfa?next=/operacao/relatorios");
  }
  const params = await searchParams;
  const one = (value: string | string[] | undefined) => typeof value === "string" ? value : "";
  return <RelatoriosView initial={{
    inicio: one(params.inicio), fim: one(params.fim), base: one(params.base),
    status: one(params.status), substituidos: one(params.substituidos) === "1",
  }} />;
}
