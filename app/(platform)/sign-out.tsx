"use client";

import { useRouter } from "next/navigation";
import { createPlatformBrowserClient } from "@/lib/platform/browser";
import { platformConfigured } from "@/lib/platform/config";
import { revokeInternalCode } from "@/lib/platform/internal-code";

export function SignOut() {
  const router = useRouter();
  if (!platformConfigured()) return null;
  return (
    <button className="platform-signout" type="button" onClick={async () => {
      const supabase = createPlatformBrowserClient();
      try { await revokeInternalCode(supabase); } catch { /* Auth logout still revokes its refresh session. */ }
      await supabase.auth.signOut();
      router.replace("/acesso");
      router.refresh();
    }}>Sair</button>
  );
}
