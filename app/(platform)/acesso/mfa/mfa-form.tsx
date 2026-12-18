"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createPlatformBrowserClient } from "@/lib/platform/browser";
import { homeForIdentity, resolveIdentity } from "@/lib/platform/identity";
import { internalCodeVerified, revokeInternalCode } from "@/lib/platform/internal-code";

type MfaState = "carregando" | "configurar" | "verificar" | "erro";

export function MfaForm() {
  const router = useRouter();
  const started = useRef(false);
  const [estado, setEstado] = useState<MfaState>("carregando");
  const [factorId, setFactorId] = useState("");
  const [qr, setQr] = useState("");
  const [segredo, setSegredo] = useState("");
  const [codigo, setCodigo] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const supabase = createPlatformBrowserClient();
    async function preparar() {
      try {
        const { data: userData, error: userError } = await supabase.auth.getUser();
        if (userError || !userData.user) {
          router.replace("/acesso");
          return;
        }
        const identity = await resolveIdentity(supabase, userData.user.id);
        if (identity.kind !== "enpulse" || identity.papel !== "administrador") {
          const destination = homeForIdentity(identity);
          if (identity.kind === "enpulse") router.replace("/acesso/codigo-interno");
          else if (destination) router.replace(destination);
          else {
            await supabase.auth.signOut();
            router.replace("/acesso");
          }
          return;
        }
        if (!(await internalCodeVerified(supabase))) {
          router.replace("/acesso/codigo-interno");
          return;
        }
        const assurance = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
        if (assurance.error) throw assurance.error;
        if (assurance.data.currentLevel === "aal2") {
          router.replace("/operacao");
          router.refresh();
          return;
        }

        const factors = await supabase.auth.mfa.listFactors();
        if (factors.error) throw factors.error;
        const verified = factors.data.totp.find((factor) => factor.status === "verified");
        if (verified) {
          setFactorId(verified.id);
          setEstado("verificar");
          return;
        }

        // O QR de um cadastro interrompido não pode ser recuperado. Limpe
        // fatores ainda não verificados antes de iniciar um novo cadastro.
        for (const factor of factors.data.all.filter((item) =>
          item.factor_type === "totp" && item.status === "unverified")) {
          const removed = await supabase.auth.mfa.unenroll({ factorId: factor.id });
          if (removed.error) throw removed.error;
        }

        const enrollment = await supabase.auth.mfa.enroll({
          factorType: "totp",
          friendlyName: "Enpulse Energia",
        });
        if (enrollment.error) throw enrollment.error;
        setFactorId(enrollment.data.id);
        setQr(enrollment.data.totp.qr_code);
        setSegredo(enrollment.data.totp.secret);
        setEstado("configurar");
      } catch {
        setEstado("erro");
        setMensagem("Não foi possível preparar a verificação. Tente entrar novamente ou contate um administrador.");
      }
    }
    void preparar();
  }, [router]);

  async function verificar(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setOcupado(true);
    setMensagem("");
    try {
      const supabase = createPlatformBrowserClient();
      const challenge = await supabase.auth.mfa.challenge({ factorId });
      if (challenge.error) throw challenge.error;
      const verification = await supabase.auth.mfa.verify({
        factorId,
        challengeId: challenge.data.id,
        code: codigo.trim(),
      });
      if (verification.error) throw verification.error;
      setCodigo("");
      setQr("");
      setSegredo("");
      router.replace("/operacao");
      router.refresh();
    } catch {
      setMensagem("Código inválido ou expirado. Abra seu autenticador e tente novamente.");
    } finally {
      setOcupado(false);
    }
  }

  async function sair() {
    const supabase = createPlatformBrowserClient();
    try { await revokeInternalCode(supabase); } catch { /* Auth logout remains available. */ }
    await supabase.auth.signOut();
    router.replace("/acesso");
    router.refresh();
  }

  const qrSrc = qr.startsWith("data:image/") ? qr : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr)}`;

  return (
    <section className="platform-card platform-auth-card" aria-label="Verificação em duas etapas">
      <h2>{estado === "configurar" ? "Configurar autenticador" : "Verificação em duas etapas"}</h2>
      {estado === "carregando" && <p className="platform-helper" role="status">Conferindo sua conta...</p>}
      {estado === "configurar" && (
        <div>
          <p className="platform-helper">Leia o QR code com um aplicativo autenticador. Depois digite o código de seis dígitos gerado nele.</p>
          <p className="platform-helper">Se recarregar esta página antes de confirmar, leia o novo QR; o anterior deixa de valer.</p>
          {qr && <img src={qrSrc} alt="QR code para configurar o autenticador" width={180} height={180} />}
          <p className="platform-helper">Se não conseguir ler o QR code, use a chave manual: <code>{segredo}</code></p>
        </div>
      )}
      {(estado === "configurar" || estado === "verificar") && (
        <form onSubmit={verificar}>
          <label htmlFor="mfa-codigo">Código do aplicativo autenticador</label>
          <input id="mfa-codigo" type="text" inputMode="numeric" autoComplete="one-time-code"
            pattern="[0-9]{6}" minLength={6} maxLength={6} required value={codigo}
            onChange={(event) => setCodigo(event.target.value.replace(/\D/g, ""))} />
          <button className="platform-button" disabled={ocupado} type="submit">
            {ocupado ? "Verificando..." : "Confirmar código"}
          </button>
        </form>
      )}
      {mensagem && <p className="platform-form-message" role="status">{mensagem}</p>}
      <button className="platform-link-button" type="button" onClick={sair}>Sair desta conta</button>
    </section>
  );
}
