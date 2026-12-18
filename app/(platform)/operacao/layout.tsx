import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { platformConfigured } from "@/lib/platform/config";
import { homeForIdentity } from "@/lib/platform/identity";
import { getRequestIdentity, getRequestUser } from "@/lib/platform/request-context";
import { SetupPending } from "../setup-pending";

export const dynamic = "force-dynamic";

export default async function OperacaoLayout({ children, pedido }: { children: ReactNode; pedido: ReactNode }) {
  if (!platformConfigured()) return <SetupPending />;
  const { user } = await getRequestUser();
  if (!user) redirect("/acesso");
  const identity = await getRequestIdentity().catch(() => null);
  if (identity?.kind !== "enpulse") redirect(identity ? homeForIdentity(identity) ?? "/acesso" : "/acesso");
  return <>{children}{pedido}</>;
}
