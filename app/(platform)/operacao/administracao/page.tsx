import Link from "next/link";
import { redirect } from "next/navigation";
import { PLATFORM_SCHEMA, platformConfigured } from "@/lib/platform/config";
import { resolveIdentity } from "@/lib/platform/identity";
import { createPlatformServerClient } from "@/lib/platform/server";
import { AccessConflict } from "../../access-conflict";
import { SetupPending } from "../../setup-pending";
import { AdministracaoView } from "./view";
import "./administracao.css";

export const dynamic = "force-dynamic";

export default async function AdministracaoPage() {
  if (!platformConfigured()) return <SetupPending />;

  const supabase = await createPlatformServerClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) redirect("/acesso");

  try {
    if ((await resolveIdentity(supabase, user.id)).kind === "conflict") return <AccessConflict />;
  } catch {
    return <main className="platform-content"><div className="platform-error" role="alert">Não foi possível conferir seu acesso. Tente novamente mais tarde.</div></main>;
  }

  const { data: integrante, error } = await supabase.schema(PLATFORM_SCHEMA)
    .from("usuarios_enpulse")
    .select("papel")
    .eq("user_id", user.id)
    .eq("ativo", true)
    .maybeSingle();

  if (error) {
    return <main className="platform-content"><div className="platform-error" role="alert">Não foi possível verificar sua permissão. Tente novamente mais tarde.</div></main>;
  }
  if (integrante?.papel !== "administrador") {
    return <main className="platform-content"><div className="platform-empty">
      <span className="platform-kicker">Acesso restrito</span>
      <h1>Administração indisponível</h1>
      <p>Somente administradores ativos da Enpulse podem gerenciar contas e distribuidoras.</p>
      <Link className="platform-button" href="/operacao">Voltar à operação</Link>
    </div></main>;
  }

  const { data: assurance, error: mfaError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (mfaError) {
    return <main className="platform-content"><div className="platform-error" role="alert">Não foi possível verificar a autenticação adicional. Tente novamente mais tarde.</div></main>;
  }
  if (assurance.currentLevel !== "aal2") redirect("/acesso/mfa?next=/operacao/administracao");

  return <AdministracaoView />;
}
