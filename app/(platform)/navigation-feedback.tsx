"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

type Pending = { destination: string; startedAt: number; anchor: HTMLAnchorElement };

// The provider stores only transient navigation state, never identity or protected data.
export function NavigationFeedback() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [visible, setVisible] = useState(false);
  const pending = useRef<Pending | null>(null);
  const delay = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    function clear() {
      pending.current?.anchor.removeAttribute("data-nav-pending");
      if (delay.current) clearTimeout(delay.current);
      if (timeout.current) clearTimeout(timeout.current);
      delay.current = null;
      timeout.current = null;
      pending.current = null;
      setVisible(false);
    }
    function onClick(event: MouseEvent) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      const anchor = target instanceof Element ? target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!anchor || anchor.target || anchor.hasAttribute("download")) return;
      const next = new URL(anchor.href, location.href);
      if (next.origin !== location.origin || next.href === location.href || next.hash && next.pathname === location.pathname && next.search === location.search) return;
      clear();
      anchor.setAttribute("data-nav-pending", "");
      pending.current = { destination: next.pathname, startedAt: performance.now(), anchor };
      delay.current = setTimeout(() => setVisible(true), 180);
      timeout.current = setTimeout(clear, 15000);
    }
    document.addEventListener("click", onClick, true);
    return () => { document.removeEventListener("click", onClick, true); clear(); };
  }, []);

  useEffect(() => {
    const navigation = pending.current;
    if (!navigation || navigation.destination !== pathname) return;
    const duration = performance.now() - navigation.startedAt;
    performance.measure("enpulse:navigation", { start: navigation.startedAt, duration });
    navigation.anchor.removeAttribute("data-nav-pending");
    if (delay.current) clearTimeout(delay.current);
    if (timeout.current) clearTimeout(timeout.current);
    pending.current = null;
    setVisible(false);
  }, [pathname, searchParams]);

  return visible ? <div className="platform-navigation-feedback" role="status" aria-live="polite">
    <span className="platform-navigation-progress" aria-hidden="true" />
    <span>Carregando a próxima tela…</span>
  </div> : null;
}
