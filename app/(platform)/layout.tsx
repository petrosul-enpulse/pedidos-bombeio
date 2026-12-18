import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { platformConfigured } from "@/lib/platform/config";
import { getRequestIdentity, getRequestUser } from "@/lib/platform/request-context";
import "../platform.css";
import { SignOut } from "./sign-out";
import { NavigationFeedback } from "./navigation-feedback";

export const dynamic = "force-dynamic";

export default async function PlatformLayout({ children }: { children: ReactNode }) {
  let signedIn = false;
  let portal: "cliente" | "operacao" | null = null;
  if (platformConfigured()) {
    try {
      const { user } = await getRequestUser();
      signedIn = Boolean(user);
      if (user) {
        const identity = await getRequestIdentity();
        if (identity?.kind === "cliente") portal = "cliente";
        if (identity?.kind === "enpulse") portal = "operacao";
      }
    } catch {
      // Keep navigation closed if authorization cannot be confirmed.
    }
  }

  return (
    <div className="platform-shell">
      <header className="platform-header">
        <div className="platform-header-inner">
          <Link className="platform-brand" href={portal ? `/${portal}` : "/acesso"} aria-label="Enpulse Energia, início" data-platform-nav>
            <span className="platform-brand-symbol" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none">
              <path d="M24 6v19" stroke="currentColor" strokeWidth="5.5" strokeLinecap="round" />
              <path d="M14.2 11.5a17.5 17.5 0 1 0 19.6 0" stroke="currentColor" strokeWidth="5.5" strokeLinecap="round" />
            </svg></span>
            <span><strong>enpulse</strong><small>energia que pulsa</small></span>
          </Link>
          <nav aria-label="Portais">
            {portal === "cliente" && <Link href="/cliente" data-platform-nav>Portal do cliente</Link>}
            {portal === "operacao" && <Link href="/operacao" data-platform-nav>Operação Enpulse</Link>}
            {portal && <Link href="/acesso/trocar-senha" data-platform-nav>Minha conta</Link>}
          </nav>
          {signedIn && <SignOut />}
        </div>
      </header>
      <Suspense fallback={null}><NavigationFeedback /></Suspense>
      {children}
      <footer className="platform-footer">Enpulse Energia · Pedidos de bombeio · Base Paulínia</footer>
    </div>
  );
}
