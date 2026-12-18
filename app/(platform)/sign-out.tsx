"use client";

import { useState } from "react";
import { createPlatformBrowserClient } from "@/lib/platform/browser";
import { platformConfigured } from "@/lib/platform/config";

export function SignOut() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  if (!platformConfigured()) return null;
  return (
    <><button className="platform-signout" type="button" disabled={busy} onClick={async () => {
      setBusy(true);
      setError(false);
      const supabase = createPlatformBrowserClient();
      try {
        const { error: signOutError } = await supabase.auth.signOut();
        if (signOutError) throw signOutError;
        // Clear the App Router's private RSC state as well as the Supabase session.
        window.location.replace("/acesso");
      } catch {
        setError(true);
        setBusy(false);
      }
    }}>{busy ? "Saindo…" : "Sair"}</button>{error && <span role="alert" className="platform-signout-error">Não foi possível sair. Tente novamente.</span>}</>
  );
}
