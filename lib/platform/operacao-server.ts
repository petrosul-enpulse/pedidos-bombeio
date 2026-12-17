import { createPlatformServerClient } from "./server";
import { PLATFORM_SCHEMA, platformConfigured } from "./config";
import { resolveIdentity } from "./identity";
import { adminError } from "./admin-server";
import { internalCodeVerified } from "./internal-code";

export async function requireOperacao() {
  if (!platformConfigured()) return {
    ok: false as const,
    response: adminError("unavailable", "Plataforma ainda não configurada.", 503),
  };
  try {
    const supabase = await createPlatformServerClient();
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user) return {
      ok: false as const,
      response: adminError("unauthorized", "Entre novamente para continuar.", 401),
    };
    const identity = await resolveIdentity(supabase, user.id);
    if (identity.kind !== "enpulse") return {
      ok: false as const,
      response: adminError("forbidden", "Acesso reservado à operação Enpulse.", 403),
    };
    if (!(await internalCodeVerified(supabase))) return {
      ok: false as const,
      response: adminError("code_required", "Confirme o código da Central para continuar.", 403),
    };
    return { ok: true as const, db: supabase.schema(PLATFORM_SCHEMA), user, identity };
  } catch {
    return {
      ok: false as const,
      response: adminError("unavailable", "Não foi possível conferir seu acesso.", 503),
    };
  }
}

export function operacaoDatabaseError(error: { code?: string }) {
  if (error.code === "42501") return adminError("forbidden", "Ação não autorizada para esta base.", 403);
  if (error.code === "23505" || error.code === "40001") {
    return adminError("conflict", "O registro já existe ou foi alterado. Atualize a página.", 409);
  }
  if (error.code === "22023" || error.code === "23514" || error.code === "23503") {
    return adminError("invalid", "Confira os dados informados.", 422);
  }
  return adminError("unavailable", "Não foi possível salvar agora.", 503);
}
