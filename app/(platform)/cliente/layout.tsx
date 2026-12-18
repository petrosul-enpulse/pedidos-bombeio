import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { platformConfigured } from "@/lib/platform/config";
import { getRequestIdentity, getRequestUser } from "@/lib/platform/request-context";
import { PedidoDraftProvider } from "./pedido-draft-context";

export const dynamic = "force-dynamic";

export default async function ClienteLayout({ children }: { children: ReactNode }) {
  if (!platformConfigured()) return children;
  const { user } = await getRequestUser();
  if (!user) redirect("/acesso");
  const identity = await getRequestIdentity().catch(() => null);
  if (identity?.kind === "cliente_nova_sessao") redirect("/acesso?renovar=1");
  if (identity?.kind === "enpulse") redirect("/operacao");
  return <PedidoDraftProvider>{children}</PedidoDraftProvider>;
}
