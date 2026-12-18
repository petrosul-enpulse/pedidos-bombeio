import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { platformConfigured } from "@/lib/platform/config";
import { homeForIdentity, resolveIdentity } from "@/lib/platform/identity";
import { createPlatformServerClient } from "@/lib/platform/server";
import { SetupPending } from "../setup-pending";

export const dynamic = "force-dynamic";

export default async function OperacaoLayout({ children }: { children: ReactNode }) {
  if (!platformConfigured()) return <SetupPending />;
  const supabase = await createPlatformServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/acesso");
  const identity = await resolveIdentity(supabase, user.id).catch(() => null);
  if (identity?.kind !== "enpulse") redirect(identity ? homeForIdentity(identity) ?? "/acesso" : "/acesso");
  return children;
}
