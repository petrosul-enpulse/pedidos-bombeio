import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { platformConfigured } from "@/lib/platform/config";
import { resolveIdentity } from "@/lib/platform/identity";
import { createPlatformServerClient } from "@/lib/platform/server";

export const dynamic = "force-dynamic";

export default async function ClienteLayout({ children }: { children: ReactNode }) {
  if (!platformConfigured()) return children;
  const supabase = await createPlatformServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/acesso");
  const identity = await resolveIdentity(supabase, user.id).catch(() => null);
  if (identity?.kind === "cliente_troca_senha") redirect("/acesso/definir-senha");
  if (identity?.kind === "cliente_credencial_vencida") redirect("/acesso/credencial-vencida");
  if (identity?.kind === "cliente_nova_sessao") redirect("/acesso?renovar=1");
  return children;
}
