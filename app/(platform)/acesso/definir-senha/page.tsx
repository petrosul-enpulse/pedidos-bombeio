import { platformConfigured } from "@/lib/platform/config";
import { SetupPending } from "../../setup-pending";
import { DefinirSenhaForm } from "./definir-senha-form";

export const dynamic = "force-dynamic";

export default function DefinirSenhaPage() {
  if (!platformConfigured()) return <SetupPending />;
  return (
    <main className="platform-content platform-auth-layout">
      <section className="platform-auth-intro">
        <span className="platform-kicker">Primeiro acesso ou recuperação</span>
        <h1>Crie uma senha só sua.</h1>
        <p>Depois de definir a senha, entre novamente com seu e-mail. A Enpulse determina seu portal pelo vínculo cadastrado.</p>
      </section>
      <DefinirSenhaForm />
    </main>
  );
}
