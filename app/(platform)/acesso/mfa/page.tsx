import { platformConfigured } from "@/lib/platform/config";
import { SetupPending } from "../../setup-pending";
import { MfaForm } from "./mfa-form";

export const dynamic = "force-dynamic";

export default function MfaPage() {
  if (!platformConfigured()) return <SetupPending />;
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
