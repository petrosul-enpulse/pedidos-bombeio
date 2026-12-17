import { redirect } from "next/navigation";
import { platformConfigured } from "@/lib/platform/config";
import { homeForIdentity, resolveIdentity } from "@/lib/platform/identity";
import { internalCodeVerified } from "@/lib/platform/internal-code";
import { createPlatformServerClient } from "@/lib/platform/server";
import { SetupPending } from "../../setup-pending";
import { CodigoInternoForm } from "./codigo-interno-form";

export const dynamic = "force-dynamic";

export default async function CodigoInternoPage() {
  if (!platformConfigured()) return <SetupPending />;
  const supabase = await createPlatformServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/acesso");
  let identity;
  try { identity = await resolveIdentity(supabase, user.id); }
  catch { return <main className="platform-content"><p className="platform-error">Não foi possível verificar seu vínculo. Tente novamente.</p></main>; }
  if (identity.kind !== "enpulse") redirect(homeForIdentity(identity) ?? "/acesso");
  let verified = false;
  try { verified = await internalCodeVerified(supabase); }
  catch {
    return <main className="platform-content"><p className="platform-error">A verificação da Central está indisponível. Tente novamente mais tarde.</p></main>;
  }
  if (verified) redirect(identity.papel === "administrador" ? "/acesso/mfa" : "/operacao");
  return <main className="platform-content platform-auth-layout">
    <section className="platform-auth-intro">
      <span className="platform-kicker">Central de Operações</span>
      <h1>Confirme o código de acesso.</h1>
      <p>Esta etapa protege a entrada da equipe Enpulse. Você continua usando sua conta individual.</p>
    </section>
    <CodigoInternoForm administrador={identity.papel === "administrador"} />
  </main>;
}
