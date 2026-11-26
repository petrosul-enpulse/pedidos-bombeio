"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createPlatformBrowserClient } from "@/lib/platform/browser";
import { PLATFORM_SCHEMA } from "@/lib/platform/config";

export function DefinirSenhaForm() {
  const router = useRouter();
  const [senha, setSenha] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [status, setStatus] = useState<"checando" | "pronto" | "sem-link" | "concluido">("checando");
  const [mensagem, setMensagem] = useState("");
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    let active = true;
    createPlatformBrowserClient().auth.getUser().then(({ data, error }) => {
      if (active) setStatus(!error && data.user ? "pronto" : "sem-link");
    }).catch(() => {
      if (active) setStatus("sem-link");
    });
    return () => { active = false; };
  }, []);

  async function definir(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (senha !== confirmacao) {
      setMensagem("As senhas digitadas não coincidem.");
      return;
    }
    setOcupado(true);
    setMensagem("");
    try {
      const supabase = createPlatformBrowserClient();
      const { error } = await supabase.auth.updateUser({ password: senha });
      if (error) {
        setMensagem("Não foi possível definir a senha. Confira as regras e tente novamente.");
        return;
      }
      setSenha("");
      setConfirmacao("");
      let inviteAccepted = false;
      try {
        const { error: inviteError } = await supabase.schema(PLATFORM_SCHEMA)
          .rpc("registrar_aceite_convite");
        inviteAccepted = !inviteError;
      } catch {
        // The password is already saved; the next sign-in retries the acceptance.
      }
      await supabase.auth.signOut();
      if (!inviteAccepted) {
        setStatus("concluido");
        setMensagem("Senha definida. Não foi possível concluir o convite agora. Entre novamente para tentar; se persistir, contate a Enpulse.");
        return;
      }
      router.replace("/acesso");
      router.refresh();
    } catch {
      setMensagem("Não foi possível concluir agora. Tente novamente.");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section className="platform-card platform-auth-card" aria-label="Definir senha">
      <h2>Definir senha</h2>
      {status === "checando" && <p className="platform-helper" role="status">Conferindo o link...</p>}
      {status === "sem-link" && (
        <div>
          <p className="platform-form-message" role="status">O link expirou ou já foi utilizado. Solicite um novo convite à Enpulse ou redefina sua senha.</p>
          <p className="platform-helper"><Link href="/acesso/recuperar">Recuperar acesso</Link></p>
        </div>
      )}
      {status === "concluido" && <p className="platform-helper"><Link href="/acesso">Entrar com a nova senha</Link></p>}
      {status === "pronto" && (
        <form onSubmit={definir}>
          <label htmlFor="nova-senha">Nova senha</label>
          <input id="nova-senha" type="password" autoComplete="new-password" minLength={12} required value={senha}
            onChange={(event) => setSenha(event.target.value)} />
          <p className="platform-helper">Use pelo menos 12 caracteres e uma senha exclusiva.</p>
          <label htmlFor="confirmar-senha">Confirme a senha</label>
          <input id="confirmar-senha" type="password" autoComplete="new-password" minLength={12} required value={confirmacao}
            onChange={(event) => setConfirmacao(event.target.value)} />
          <button className="platform-button" type="submit" disabled={ocupado}>
            {ocupado ? "Salvando..." : "Definir senha"}
          </button>
        </form>
      )}
      {mensagem && <p className="platform-form-message" role="status">{mensagem}</p>}
    </section>
  );
}
