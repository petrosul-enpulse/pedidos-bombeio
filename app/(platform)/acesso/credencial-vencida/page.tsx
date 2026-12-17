import Link from "next/link";

export const dynamic = "force-dynamic";

export default function CredencialVencidaPage() {
  return <main className="platform-content platform-auth-layout">
    <section className="platform-auth-intro">
      <span className="platform-kicker">Acesso do cliente</span>
      <h1>Seu acesso precisa de uma nova credencial.</h1>
      <p>A senha temporária venceu ou o cadastro não foi concluído. Peça à Enpulse para reemitir o acesso.</p>
    </section>
    <section className="platform-card platform-auth-card">
      <h2>Credencial indisponível</h2>
      <p>Se você recebeu um link de verificação, o cadastro ainda precisa ser concluído pela Enpulse.</p>
      <p className="platform-helper"><Link href="/acesso">Voltar para o acesso</Link></p>
    </section>
  </main>;
}
