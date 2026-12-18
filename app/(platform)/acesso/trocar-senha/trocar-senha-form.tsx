"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createPlatformBrowserClient } from "@/lib/platform/browser";

export function TrocarSenhaForm({ email }: { email: string }) {
  const router = useRouter();
  const [atual, setAtual] = useState("");
  const [nova, setNova] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function salvar(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMensagem("");
    if (nova.length < 8 || nova !== confirmacao || nova === atual) {
      setMensagem("Use uma senha nova com ao menos oito caracteres e confirme-a corretamente.");
      return;
    }
    setOcupado(true);
    try {
      const supabase = createPlatformBrowserClient();
      const { error: reauthError } = await supabase.auth.signInWithPassword({ email, password: atual });
      if (reauthError) {
        setMensagem("Senha atual incorreta.");
        return;
      }
      const { error } = await supabase.auth.updateUser({ password: nova });
      if (error) {
        setMensagem("Não foi possível alterar a senha. Confira os requisitos e tente novamente.");
        return;
      }
      setAtual(""); setNova(""); setConfirmacao("");
      await supabase.auth.signOut();
      router.replace("/acesso?senha_alterada=1");
      router.refresh();
    } catch {
      setMensagem("Não foi possível alterar a senha agora. Tente novamente.");
    } finally { setOcupado(false); }
  }

  return <section className="platform-card platform-auth-card" aria-label="Trocar senha">
    <form onSubmit={salvar}>
      <label htmlFor="senha-atual">Senha atual</label>
      <input id="senha-atual" type="password" autoComplete="current-password" required value={atual} onChange={(e) => setAtual(e.target.value)} />
      <label htmlFor="senha-nova">Nova senha</label>
      <input id="senha-nova" type="password" autoComplete="new-password" minLength={8} required value={nova} onChange={(e) => setNova(e.target.value)} />
      <label htmlFor="senha-confirmacao">Confirme a nova senha</label>
      <input id="senha-confirmacao" type="password" autoComplete="new-password" minLength={8} required value={confirmacao} onChange={(e) => setConfirmacao(e.target.value)} />
      <button className="platform-button" disabled={ocupado} type="submit">{ocupado ? "Salvando..." : "Salvar nova senha"}</button>
    </form>
    {mensagem && <p className="platform-form-message" role="status">{mensagem}</p>}
  </section>;
}
