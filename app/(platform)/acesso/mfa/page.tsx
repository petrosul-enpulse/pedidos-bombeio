import { platformConfigured } from "@/lib/platform/config";
import { SetupPending } from "../../setup-pending";
import { MfaForm } from "./mfa-form";
import { redirect } from "next/navigation";
import { homeForIdentity, resolveIdentity } from "@/lib/platform/identity";
import { internalCodeVerified } from "@/lib/platform/internal-code";
import { createPlatformServerClient } from "@/lib/platform/server";

export const dynamic = "force-dynamic";

export default async function MfaPage() {
  if (!platformConfigured()) return <SetupPending />;
  const supabase = await createPlatformServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/acesso");
  const identity = await resolveIdentity(supabase, user.id).catch(() => null);
  if (identity?.kind !== "enpulse") redirect(identity ? homeForIdentity(identity) ?? "/acesso" : "/acesso");
  if (identity.papel !== "administrador") redirect("/operacao");
  let verified = false;
  try { verified = await internalCodeVerified(supabase); }
  catch { return <main className="platform-content"><p className="platform-error">Não foi possível verificar o código da Central. Tente novamente.</p></main>; }
  if (!verified) redirect("/acesso/codigo-interno");
  return (
    <main className="platform-content platform-auth-layout">
      <section className="platform-auth-intro">
        <span className="platform-kicker">Proteção da administração</span>
        <h1>Confirme que é você.</h1>
        <p>Administradores da Enpulse usam uma segunda etapa de verificação para gerir clientes e acessos.</p>
      </section>
      <MfaForm />
    </main>
  );
}
