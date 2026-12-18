import { platformConfigured } from "@/lib/platform/config";
import { SetupPending } from "../setup-pending";
import { AcessoForm } from "./acesso-form";

export default async function AcessoPage({ searchParams }: {
  searchParams: Promise<{ erro?: string; renovar?: string; senha_alterada?: string }>;
}) {
  if (!platformConfigured()) return <SetupPending />;
  const { erro, renovar, senha_alterada } = await searchParams;
  return (
    <main className="platform-content platform-auth-layout">
      <section className="platform-auth-intro">
        <span className="platform-kicker">Acesso seguro</span>
        <h1>Bem-vindo à plataforma de bombeio.</h1>
        <p>Entre com seu e-mail e senha. Seu acesso individual determina automaticamente o portal e as empresas que você pode consultar.</p>
        <div className="platform-auth-note">Ainda não tem acesso? Solicite suas credenciais à equipe Enpulse. O cadastro é feito pela empresa.</div>
      </section>
      <AcessoForm linkInvalido={erro === "link"} novaSessao={renovar === "1"} senhaAlterada={senha_alterada === "1"} />
    </main>
  );
}
