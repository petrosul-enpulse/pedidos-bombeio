"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createPlatformBrowserClient } from "@/lib/platform/browser";
import { PLATFORM_SCHEMA } from "@/lib/platform/config";

export function DefinirSenhaForm() {
  const router = useRouter();
  const [senhaAtual, setSenhaAtual] = useState("");
  const [senha, setSenha] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [status, setStatus] = useState<"checando" | "pronto" | "sem-link" | "concluido">("checando");
  const [mensagem, setMensagem] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [credencialProvisoria, setCredencialProvisoria] = useState(false);

  useEffect(() => {
    let active = true;
    const supabase = createPlatformBrowserClient();
    supabase.auth.getUser().then(async ({ data, error }) => {
      if (!active) return;
      if (error || !data.user) { setStatus("sem-link"); return; }
      const credential = await supabase.schema(PLATFORM_SCHEMA)
        .from("credenciais_cliente").select("estado,expira_em")
        .eq("user_id", data.user.id).maybeSingle();
      if (!active) return;
      if (credential.error) { setStatus("sem-link"); return; }
      if (credential.data && credential.data.estado !== "trocada") {
        if (credential.data.estado !== "pendente" ||
          new Date(credential.data.expira_em).getTime() <= Date.now()) {
          router.replace("/acesso/credencial-vencida");
          return;
        }
        setCredencialProvisoria(true);
      }
      setStatus("pronto");
    }).catch(() => { if (active) setStatus("sem-link"); });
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
      if (credencialProvisoria) {
        const response = await fetch("/api/v1/acesso/trocar-senha", {
          method: "POST", cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ senhaAtual, novaSenha: senha }),
        });
        if (!response.ok) {
          const result: { codigo?: string; mensagem?: string } = await response.json().catch(() => ({}));
          if (result.codigo === "blocked") {
            setSenhaAtual(""); setSenha(""); setConfirmacao("");
          }
          setMensagem(result.mensagem ?? "Não foi possível trocar a senha. Tente novamente.");
          return;
        }
        setSenhaAtual(""); setSenha(""); setConfirmacao("");
        await supabase.auth.signOut();
        router.replace("/acesso");
        router.refresh();
        return;
      }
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
          {credencialProvisoria && <>
            <p className="platform-helper">Informe a senha temporária entregue pela Enpulse e escolha uma nova senha. A credencial provisória vence 24 horas após a emissão.</p>
            <label htmlFor="senha-atual">Senha atual</label>
            <input id="senha-atual" type="password" autoComplete="current-password" required
              value={senhaAtual} onChange={(event) => setSenhaAtual(event.target.value)} />
          </>}
          <label htmlFor="nova-senha">Nova senha</label>
          <input id="nova-senha" type="password" autoComplete="new-password" minLength={12} required value={senha}
            onChange={(event) => setSenha(event.target.value)} />
          <p className="platform-helper">Use pelo menos 12 caracteres e uma senha exclusiva.</p>
          <label htmlFor="confirmar-senha">Confirme a senha</label>
          <input id="confirmar-senha" type="password" autoComplete="new-password" minLength={12} required value={confirmacao}
            onChange={(event) => setConfirmacao(event.target.value)} />
          <button className="platform-button" type="submit" disabled={ocupado}>
            {ocupado ? "Salvando..." : credencialProvisoria ? "Trocar senha e liberar acesso" : "Definir senha"}
          </button>
        </form>
      )}
      {mensagem && <p className="platform-form-message" role="status">{mensagem}</p>}
    </section>
  );
}
