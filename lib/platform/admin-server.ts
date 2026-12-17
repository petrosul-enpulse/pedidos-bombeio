import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { PLATFORM_SCHEMA, platformConfigured, platformEnvironment } from "./config";
import { createPlatformServerClient } from "./server";
import { internalCodeVerified } from "./internal-code";

export type PlatformClient = Awaited<ReturnType<typeof createPlatformServerClient>>;

export function adminError(codigo: string, mensagem: string, status: number) {
  return NextResponse.json({ codigo, mensagem }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function requireAdministrator() {
  if (!platformConfigured()) {
    return { ok: false as const, response: adminError("unavailable", "Plataforma ainda não configurada.", 503) };
  }
  const supabase = await createPlatformServerClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) {
    return { ok: false as const, response: adminError("unauthorized", "Entre novamente para continuar.", 401) };
  }
  const db = supabase.schema(PLATFORM_SCHEMA);
  const { data: membership, error: membershipError } = await db.from("usuarios_enpulse")
    .select("papel, ativo").eq("user_id", user.id).maybeSingle();
  if (membershipError) {
    return { ok: false as const, response: adminError("unavailable", "Não foi possível verificar seu acesso.", 503) };
  }
  if (!membership?.ativo || membership.papel !== "administrador") {
    return { ok: false as const, response: adminError("forbidden", "Acesso reservado à administração Enpulse.", 403) };
  }
  try {
    if (!(await internalCodeVerified(supabase))) {
      return { ok: false as const, response: adminError("code_required", "Confirme o código da Central para continuar.", 403) };
    }
  } catch {
    return { ok: false as const, response: adminError("unavailable", "Não foi possível verificar o código da Central.", 503) };
  }
  const { data: assurance, error: assuranceError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (assuranceError || assurance?.currentLevel !== "aal2") {
    return { ok: false as const, response: adminError("mfa_required", "Confirme o segundo fator para administrar acessos.", 403) };
  }
  return { ok: true as const, supabase, db, user };
}

export function requireSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) {
    return adminError("forbidden", "Origem não autorizada.", 403);
  }
  return null;
}

export function createPlatformAdminClient() {
  const { url } = platformEnvironment();
  const key = process.env.SUPABASE_PLATFORM_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Chave privada de provisionamento ausente");
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
}

export async function readAdminBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const text = await request.text();
    if (text.length > 20_000) return null;
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value)
      ? value as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

export function emailValue(value: unknown) {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

export function uuidValue(value: unknown) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
    ? value
    : null;
}

export function uuidArray(value: unknown) {
  return Array.isArray(value) && value.length <= 100 && value.every((item) => uuidValue(item))
    ? [...new Set(value as string[])]
    : null;
}

export function adminDatabaseError(error: { code?: string; message?: string }) {
  if (error.code === "42501" && error.message?.includes("Último administrador")) {
    return adminError("last_admin", "Mantenha pelo menos um administrador ativo. Convide outro antes de alterar este acesso.", 409);
  }
  const status = error.code === "42501" ? 403
    : error.code === "23505" ? 409
      : error.code === "22023" || error.code === "23514" || error.code === "23503" ? 422
        : 503;
  const message = status === 403 ? "Você não pode executar esta ação."
    : status === 409 ? "O cadastro já existe ou foi alterado por outra pessoa."
      : status === 422 ? "Confira os dados e os vínculos informados."
        : "Não foi possível concluir a operação no banco.";
  return adminError(status === 503 ? "unavailable" : "rejected", message, status);
}

export function inviteError(error: { code?: string; status?: number }) {
  if (error.code === "email_exists" || error.status === 422) {
    return adminError("conflict", "Este e-mail já existe. Confirme a identidade e use Vincular conta existente verificada.", 409);
  }
  return adminError("invite_failed", "Não foi possível enviar o convite. Confira o serviço de e-mail e tente novamente.", 503);
}
