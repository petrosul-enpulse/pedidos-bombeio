"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, type ReactNode } from "react";

export function IntentLink({ href, children }: { href: string; children: ReactNode }) {
  const router = useRouter();
  const prefetched = useRef(false);
  function prefetch() {
    if (prefetched.current) return;
    prefetched.current = true;
    router.prefetch(href);
  }
  return <Link href={href} prefetch={false} onMouseEnter={prefetch} onFocus={prefetch} data-platform-nav>{children}</Link>;
}
