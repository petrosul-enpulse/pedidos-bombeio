import type { SupabaseClient } from "@supabase/supabase-js";
import { PLATFORM_SCHEMA } from "./config";

export type EnpulseRole = "leitura" | "operador" | "gestor" | "administrador";

export type PlatformIdentity =
  | { kind: "enpulse"; papel: EnpulseRole }
  | { kind: "cliente"; clienteIds: string[] }
  | { kind: "cliente_troca_senha" }
  | { kind: "cliente_credencial_vencida" }
  | { kind: "cliente_nova_sessao" }
  | { kind: "none" }
  | { kind: "conflict" };

/**
 * The database is the authority for access. Email domains, URL parameters and
 * editable Auth metadata never grant a portal role.
 */
export async function resolveIdentity(
  supabase: SupabaseClient,
  userId: string,
): Promise<PlatformIdentity> {
  const db = supabase.schema(PLATFORM_SCHEMA);
  const [internal, customerLinks, credential] = await Promise.all([
    db.from("usuarios_enpulse")
      .select("papel")
      .eq("user_id", userId)
      .eq("ativo", true)
      .maybeSingle(),
    db.from("usuarios_cliente")
      .select("cliente_id")
      .eq("user_id", userId)
      .eq("ativo", true),
    db.from("credenciais_cliente")
      .select("estado, expira_em")
      .eq("user_id", userId)
      .maybeSingle(),
  ]);

  if (internal.error || customerLinks.error || credential.error) {
    throw new Error("Não foi possível conferir os vínculos de acesso.");
  }

  const linkedIds = [...new Set((customerLinks.data ?? []).map((link) => link.cliente_id))];
  const role = internal.data?.papel as EnpulseRole | undefined;
  // Detect the conflicting memberships before querying clientes. RLS closes
  // that table to conflicted identities, so using its result would hide the
  // conflict and incorrectly select the internal portal.
  if (role && linkedIds.length > 0) return { kind: "conflict" };
  if (linkedIds.length > 0 && credential.data && credential.data.estado !== "trocada") {
    return credential.data.estado === "pendente" &&
      new Date(credential.data.expira_em).getTime() > Date.now()
      ? { kind: "cliente_troca_senha" }
      : { kind: "cliente_credencial_vencida" };
  }
  if (linkedIds.length > 0 && credential.data?.estado === "trocada") {
    const session = await db.rpc("credencial_cliente_liberada");
    if (session.error) throw new Error("Não foi possível conferir a sessão do cliente.");
    if (session.data !== true) return { kind: "cliente_nova_sessao" };
  }
  let activeClientIds: string[] = [];
  if (linkedIds.length > 0) {
    const clients = await db.from("clientes")
      .select("id")
      .in("id", linkedIds)
      .eq("ativo", true);
    if (clients.error) throw new Error("Não foi possível conferir os clientes ativos.");
    activeClientIds = (clients.data ?? []).map((client) => client.id);
  }

  if (role) return { kind: "enpulse", papel: role };
  if (activeClientIds.length > 0) return { kind: "cliente", clienteIds: activeClientIds };
  return { kind: "none" };
}

export function homeForIdentity(identity: PlatformIdentity): string | null {
  if (identity.kind === "enpulse") return "/acesso/codigo-interno";
  if (identity.kind === "cliente_troca_senha") return "/acesso/definir-senha";
  if (identity.kind === "cliente_credencial_vencida") return "/acesso/credencial-vencida";
  if (identity.kind === "cliente_nova_sessao") return "/acesso?renovar=1";
  if (identity.kind === "cliente") return "/cliente";
  return null;
}
