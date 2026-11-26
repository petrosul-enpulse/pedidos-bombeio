"use client";

import Link from "next/link";
import { useState } from "react";
import { createPlatformBrowserClient } from "@/lib/platform/browser";

export function RecuperarForm() {
  const [email, setEmail] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [enviado, setEnviado] = useState(false);

  async function solicitar(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setOcupado(true);
    try {
      await createPlatformBrowserClient().auth.resetPasswordForEmail(email.trim().toLowerCase(), {
        redirectTo: `${window.location.origin}/acesso/ativar`,
      });
    } catch {
      // The public result remains generic for registered and unknown addresses.
    } finally {
      // Do not expose whether the address exists or whether sending was rate-limited.
      setEnviado(true);
      setOcupado(false);
    }
  }

  return (
    <section className="platform-card platform-auth-card" aria-label="Redefinir senha">
      <h2>Recuperar acesso</h2>
      {enviado ? (
        <p className="platform-form-message" role="status">Se o e-mail estiver cadastrado, enviaremos um link para definir uma nova senha.</p>
      ) : (
        <form onSubmit={solicitar}>
          <label htmlFor="recuperar-email">E-mail</label>
          <input id="recuperar-email" type="email" autoComplete="email" required value={email}
            onChange={(event) => setEmail(event.target.value)} />
          <button className="platform-button" type="submit" disabled={ocupado}>
            {ocupado ? "Enviando..." : "Enviar instruções"}
          </button>
        </form>
      )}
      <p className="platform-helper"><Link href="/acesso">Voltar para entrar</Link></p>
    </section>
  );
}
