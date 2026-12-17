import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { platformConfigured } from "@/lib/platform/config";
import { homeForIdentity, resolveIdentity } from "@/lib/platform/identity";
import { internalCodeVerified } from "@/lib/platform/internal-code";
import { createPlatformServerClient } from "@/lib/platform/server";
import { SetupPending } from "../setup-pending";

export const dynamic = "force-dynamic";

export default async function OperacaoLayout({ children }: { children: ReactNode }) {
  if (!platformConfigured()) return <SetupPending />;
  const supabase = await createPlatformServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/acesso");
  const identity = await resolveIdentity(supabase, user.id).catch(() => null);
  if (identity?.kind !== "enpulse") redirect(identity ? homeForIdentity(identity) ?? "/acesso" : "/acesso");
  let verified = false;
  try { verified = await internalCodeVerified(supabase); }
  catch { return <main className="platform-content"><p className="platform-error">Não foi possível verificar o código da Central. Tente novamente.</p></main>; }
  if (!verified) redirect("/acesso/codigo-interno");
  if (identity.papel === "administrador") {
    const { data: assurance, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error) return <main className="platform-content"><p className="platform-error">Não foi possível confirmar a autenticação adicional.</p></main>;
    if (assurance.currentLevel !== "aal2") redirect("/acesso/mfa");
  }
  return children;
}
