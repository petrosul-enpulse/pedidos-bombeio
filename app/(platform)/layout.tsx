import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { platformConfigured } from "@/lib/platform/config";
import { getRequestIdentity, getRequestUser } from "@/lib/platform/request-context";
import "../platform.css";
import { NavigationFeedback } from "./navigation-feedback";
import { PlatformSidebar, type SidebarItem } from "./platform-sidebar";

export const dynamic = "force-dynamic";

export default async function PlatformLayout({ children }: { children: ReactNode }) {
  let signedIn = false;
  let portal: "cliente" | "operacao" | null = null;
  let sidebarItems: SidebarItem[] = [];
  if (platformConfigured()) {
    try {
      const { user } = await getRequestUser();
      signedIn = Boolean(user);
      if (user) {
        const identity = await getRequestIdentity();
        if (identity?.kind === "cliente") {
          portal = "cliente";
          sidebarItems = [
            { href: "/cliente", label: "Meus pedidos", symbol: "▤" },
            ...(identity.solicitanteIds.length ? [{ href: "/cliente/novo", label: "Novo pedido", symbol: "+" }] : []),
            { href: "/acesso/trocar-senha", label: "Minha conta", symbol: "⚙" },
          ];
        }
        if (identity?.kind === "enpulse") {
          portal = "operacao";
          sidebarItems = [
            { href: "/operacao", label: "Fila de pedidos", symbol: "▤" },
            ...(["gestor", "administrador"].includes(identity.papel) ? [{ href: "/operacao/programacao", label: "Janela de envio", symbol: "◷" }] : []),
            { href: "/operacao/relatorios", label: "Relatórios", symbol: "▥" },
            ...(["gestor","administrador"].includes(identity.papel) ? [{href:"/operacao/administracao/regras-ia",label:"Regras do parecer",symbol:"≡"}] : []),
            ...(identity.papel === "administrador" ? [{ href: "/operacao/administracao", label: "Acessos e clientes", symbol: "♙" }] : []),
            { href: "/acesso/trocar-senha", label: "Minha conta", symbol: "⚙" },
          ];
        }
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
          {signedIn && <span className="platform-header-context">{portal === "cliente" ? "Portal do cliente" : portal === "operacao" ? "Operação Enpulse" : "Acesso"}</span>}
        </div>
      </header>
      <Suspense fallback={null}><NavigationFeedback /></Suspense>
      {portal ? <Suspense fallback={children}><PlatformSidebar title={portal === "cliente" ? "Portal do cliente" : "Operação Enpulse"} items={sidebarItems}>{children}</PlatformSidebar></Suspense> : children}
      <footer className="platform-footer">Enpulse Energia · Pedidos de bombeio · Base Paulínia</footer>
    </div>
  );
}
