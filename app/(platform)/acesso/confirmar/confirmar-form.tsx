"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type Token = { code: string; sb_flow_id: string; token_hash: string; type: string; fluxo: string };

export function ConfirmarAcessoForm({ token }: { token: Token | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    // O token fica apenas na memoria da pagina, fora da barra do navegador.
    window.history.replaceState(window.history.state, "", "/acesso/confirmar");
  }, []);

  async function confirm() {
    if (!token || busy) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/acesso/ativar", {
        method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(token),
      });
      const result: { destino?: string } = await response.json().catch(() => ({}));
      if (!response.ok || !result.destino) {
        setMessage("O link expirou ou já foi utilizado. Peça outro acesso à Enpulse.");
        return;
      }
      router.replace(result.destino);
      router.refresh();
    } catch {
      setMessage("Não foi possível confirmar agora. Tente novamente.");
    } finally { setBusy(false); }
  }
  return <section className="platform-card platform-auth-card" aria-label="Confirmar acesso">
    <h2>Confirmar e-mail ou recuperação</h2>
    {token ? <>
      <p>Continue apenas se você solicitou este acesso ou esperava uma mensagem da Enpulse.</p>
      <button className="platform-button" type="button" onClick={() => void confirm()} disabled={busy}>
        {busy ? "Confirmando..." : "Confirmar acesso"}
      </button>
    </> : <p className="platform-form-message">Este link está incompleto. Peça outro acesso à Enpulse.</p>}
    {message && <p className="platform-form-message" role="alert">{message}</p>}
    <p className="platform-helper"><Link href="/acesso">Voltar ao login</Link></p>
  </section>;
}
