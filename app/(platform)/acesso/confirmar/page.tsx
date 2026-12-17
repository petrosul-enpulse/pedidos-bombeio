import { ConfirmarAcessoForm } from "./confirmar-form";

export const dynamic = "force-dynamic";

export default async function ConfirmarAcessoPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const value = (key: string) => typeof params[key] === "string" ? params[key] as string : "";
  const token = {
    code: value("code"), sb_flow_id: value("sb_flow_id"),
    token_hash: value("token_hash"), type: value("type"), fluxo: value("fluxo"),
  };
  const valid = Boolean(token.code || (token.token_hash && token.type));
  return <main className="platform-content platform-auth-layout">
    <meta name="referrer" content="no-referrer" />
    <section className="platform-auth-intro">
      <span className="platform-kicker">Confirmação de acesso</span>
      <h1>Confirme para continuar.</h1>
      <p>O link será utilizado quando você clicar no botão. Depois, siga as instruções para entrar no portal.</p>
    </section>
    <ConfirmarAcessoForm token={valid ? token : null} />
  </main>;
}
