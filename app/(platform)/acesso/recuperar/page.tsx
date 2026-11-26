import { platformConfigured } from "@/lib/platform/config";
import { SetupPending } from "../../setup-pending";
import { RecuperarForm } from "./recuperar-form";

export default function RecuperarPage() {
  if (!platformConfigured()) return <SetupPending />;
  return (
    <main className="platform-content platform-auth-layout">
      <section className="platform-auth-intro">
        <span className="platform-kicker">Recuperar acesso</span>
        <h1>Defina uma nova senha.</h1>
        <p>Informe o e-mail autorizado. Se houver uma conta ativa, você receberá as instruções de redefinição.</p>
      </section>
      <RecuperarForm />
    </main>
  );
}
