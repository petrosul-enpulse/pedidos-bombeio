import Link from "next/link";

export const dynamic = "force-dynamic";

export default function CredencialVencidaPage() {
  return <main className="platform-content platform-auth-layout">
    <section className="platform-auth-intro">
      <span className="platform-kicker">Acesso do cliente</span>
      <h1>Seu acesso precisa ser redefinido.</h1>
      <p>Peça à equipe Enpulse para conferir seu cadastro e entregar uma nova senha.</p>
    </section>
    <section className="platform-card platform-auth-card">
      <h2>Credencial indisponível</h2>
      <p>O administrador pode redefinir a senha diretamente na Central de Operações.</p>
      <p className="platform-helper"><Link href="/acesso">Voltar para o acesso</Link></p>
    </section>
  </main>;
}
