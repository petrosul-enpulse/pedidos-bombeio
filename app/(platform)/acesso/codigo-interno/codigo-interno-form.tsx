"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function CodigoInternoForm({ administrador }: { administrador: boolean }) {
  const router = useRouter();
  const [codigo, setCodigo] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function verificar(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setOcupado(true);
    setMensagem("");
    try {
      const response = await fetch("/api/v1/acesso/codigo-interno", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({ codigo }),
      });
      const result = await response.json() as { mensagem?: string };
      setCodigo("");
      if (!response.ok) {
        setMensagem(result.mensagem ?? "Não foi possível verificar o código.");
        return;
      }
      router.replace(administrador ? "/acesso/mfa" : "/operacao");
      router.refresh();
    } catch {
      setCodigo("");
      setMensagem("Não foi possível verificar o código agora. Tente novamente.");
    } finally { setOcupado(false); }
  }

  return <section className="platform-card platform-auth-card" aria-label="Código da Central">
    <h2>Código da Central</h2>
    <p className="platform-helper">Digite o código de seis dígitos informado pela Enpulse.</p>
    <form onSubmit={verificar}>
      <label htmlFor="codigo-interno">Código de acesso</label>
      <input id="codigo-interno" type="password" inputMode="numeric"
        autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6}
        required value={codigo} onChange={(event) => setCodigo(event.target.value.replace(/\D/g, ""))} />
      <button type="submit" className="platform-button" disabled={ocupado}>
        {ocupado ? "Verificando..." : "Confirmar código"}
      </button>
    </form>
    {mensagem && <p className="platform-form-message" role="status">{mensagem}</p>}
  </section>;
}
