"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";

export function PedidoDrawer({ children }: { children: ReactNode }) {
  const router = useRouter();
  const dialog = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); router.back(); }
      if (event.key !== "Tab" || !dialog.current) return;
      const focusables = [...dialog.current.querySelectorAll<HTMLElement>("a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex='-1'])")];
      if (!focusables.length) { event.preventDefault(); dialog.current.focus(); return; }
      const first = focusables[0], last = focusables[focusables.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !dialog.current.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("keydown", onKeyDown); document.body.style.overflow = originalOverflow; previousFocus.current?.focus(); };
  }, [router]);
  return <div className="platform-drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) router.back(); }}>
    <div className="platform-drawer" role="dialog" aria-modal="true" aria-label="Detalhe do pedido" tabIndex={-1} ref={dialog}>
      <div className="platform-drawer-toolbar"><span>Fila de pedidos</span><button type="button" onClick={() => router.back()} aria-label="Fechar detalhe e voltar à fila">Fechar ×</button></div>
      {children}
    </div>
  </div>;
}
