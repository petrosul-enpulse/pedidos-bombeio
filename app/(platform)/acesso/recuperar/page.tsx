import Link from "next/link";

export default function RecuperarPage() {
  return (
    <main className="platform-content platform-auth-layout">
      <section className="platform-auth-intro">
        <span className="platform-kicker">Ajuda com o acesso</span>
        <h1>Precisa de uma nova senha?</h1>
        <p>Peça à equipe Enpulse para redefinir sua senha. O administrador entregará a nova credencial diretamente a você.</p>
      </section>
      <section className="platform-card platform-auth-card">
        <h2>Acesso à plataforma</h2>
        <p>Para entrar, use o e-mail e a senha informados pela Enpulse.</p>
        <p className="platform-helper"><Link href="/acesso">Voltar ao login</Link></p>
      </section>
    </main>
  );
}
