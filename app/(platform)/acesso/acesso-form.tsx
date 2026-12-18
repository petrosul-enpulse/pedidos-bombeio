"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createPlatformBrowserClient } from "@/lib/platform/browser";
import { homeForIdentity, resolveIdentity } from "@/lib/platform/identity";

export function AcessoForm({ linkInvalido = false, novaSessao = false, senhaAlterada = false }: {
  linkInvalido?: boolean; novaSessao?: boolean; senhaAlterada?: boolean;
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [mensagem, setMensagem] = useState(linkInvalido
    ? "Este link não está ativo nesta etapa. Entre com o e-mail e a senha fornecidos pela Enpulse."
    : novaSessao ? "Entre novamente com sua senha própria para abrir uma nova sessão segura."
    : senhaAlterada ? "Senha alterada. Entre novamente com a nova senha." : "");
  const [ocupado, setOcupado] = useState(false);

  async function entrar(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setOcupado(true);
    setMensagem("");
    const supabase = createPlatformBrowserClient();
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password: senha,
      });
      if (error || !data.user) {
        setMensagem("E-mail ou senha inválidos. Peça à Enpulse para redefinir seu acesso, se necessário.");
        return;
      }

      const identity = await resolveIdentity(supabase, data.user.id);
      const destination = homeForIdentity(identity);
      if (!destination) {
        await supabase.auth.signOut();
        setMensagem(identity.kind === "conflict"
          ? "Seu acesso precisa de revisão pela Enpulse. Contate um administrador."
          : "Seu acesso ainda não está ativo. Contate a Enpulse.");
        return;
      }

      setSenha("");
      router.replace(destination);
      router.refresh();
    } catch {
      await supabase.auth.signOut();
      setMensagem("Não foi possível conferir seu acesso agora. Tente novamente.");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section className="platform-card platform-auth-card" aria-label="Entrar na plataforma">
      <span className="platform-kicker">Acesso individual</span>
      <h2>Entrar na plataforma</h2>
      <form onSubmit={entrar}>
        <label htmlFor="acesso-email">E-mail</label>
        <input id="acesso-email" type="email" autoComplete="username" required value={email}
          onChange={(event) => setEmail(event.target.value)} placeholder="voce@empresa.com.br" />
        <label htmlFor="acesso-senha">Senha</label>
        <input id="acesso-senha" type="password" autoComplete="current-password" required value={senha}
          onChange={(event) => setSenha(event.target.value)} />
        <button className="platform-button" disabled={ocupado} type="submit">
          {ocupado ? "Entrando..." : "Entrar"}
        </button>
      </form>
      {mensagem && <p className="platform-form-message" role="status">{mensagem}</p>}
    </section>
  );
}
