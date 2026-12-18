"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { SignOut } from "./sign-out";

export type SidebarItem = { href: string; label: string; symbol: string };

export function PlatformSidebar({ title, items, children }: {
  title: string; items: SidebarItem[]; children: ReactNode;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const clienteId = title === "Portal do cliente" ? searchParams.get("cliente") : null;
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : toggleRef.current;
    const panel = panelRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusFrame = window.requestAnimationFrame(() => panel?.querySelector<HTMLElement>("a,button")?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setOpen(false); toggleRef.current?.focus(); return; }
      if (event.key !== "Tab" || !panel) return;
      const focusable = [...panel.querySelectorAll<HTMLElement>("a[href],button:not([disabled])")];
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable.at(-1)!;
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => { window.cancelAnimationFrame(focusFrame); document.removeEventListener("keydown", onKeyDown); document.body.style.overflow = previousOverflow; before?.focus(); };
  }, [open]);

  return <div className="platform-workspace">
    <div className="platform-mobile-bar">
      <button ref={toggleRef} type="button" aria-expanded={open} aria-controls="platform-sidebar" onClick={() => setOpen(true)}>☰ <span>Menu</span></button>
      <strong>{title}</strong>
    </div>
    {open && <button className="platform-sidebar-scrim" type="button" aria-label="Fechar menu" onClick={() => setOpen(false)} />}
    <aside ref={panelRef} id="platform-sidebar" className={`platform-sidebar${open ? " is-open" : ""}`} role={open ? "dialog" : undefined} aria-modal={open ? true : undefined} aria-label={`Navegação ${title}`}>
      <div className="platform-sidebar-heading"><span className="platform-kicker">Enpulse Energia</span><strong>{title}</strong></div>
      <nav aria-label={`Seções do ${title}`}>
        {items.map((item) => {
          const active = item.href === "/operacao" || item.href === "/cliente"
            ? pathname === item.href || pathname.startsWith(`${item.href}/pedidos/`)
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
          const href = clienteId && (item.href === "/cliente" || item.href === "/cliente/novo")
            ? `${item.href}?cliente=${encodeURIComponent(clienteId)}` : item.href;
          return <Link key={item.href} href={href} aria-current={active ? "page" : undefined} data-platform-nav onClick={() => setOpen(false)}>
            <span className="platform-sidebar-symbol" aria-hidden="true">{item.symbol}</span><span>{item.label}</span>
          </Link>;
        })}
      </nav>
      <div className="platform-sidebar-footer"><SignOut /></div>
    </aside>
    <div className="platform-workspace-content">{children}</div>
  </div>;
}
