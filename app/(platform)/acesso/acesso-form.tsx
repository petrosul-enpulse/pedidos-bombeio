"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createPlatformBrowserClient } from "@/lib/platform/browser";
import { PLATFORM_SCHEMA } from "@/lib/platform/config";
import { homeForIdentity, resolveIdentity } from "@/lib/platform/identity";

export function AcessoForm({ linkInvalido = false, novaSessao = false }: {
  linkInvalido?: boolean; novaSessao?: boolean;
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [mensagem, setMensagem] = useState(linkInvalido
    ? "O link expirou ou já foi utilizado. Solicite um novo convite ou redefina sua senha."
    : novaSessao ? "Entre novamente com sua senha própria para abrir uma nova sessão segura." : "");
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
        setMensagem("E-mail ou senha inválidos. Confira os dados ou recupere seu acesso.");
        return;
      }

      const { error: inviteError } = await supabase.schema(PLATFORM_SCHEMA)
        .rpc("registrar_aceite_convite");
      if (inviteError) throw inviteError;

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
      <p className="platform-helper"><Link href="/acesso/recuperar">Esqueci minha senha</Link></p>
      {mensagem && <p className="platform-form-message" role="status">{mensagem}</p>}
    </section>
  );
}
