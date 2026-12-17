import { NextResponse } from "next/server";
import { adminError, requireSameOrigin } from "@/lib/platform/admin-server";
import { PLATFORM_SCHEMA, platformConfigured } from "@/lib/platform/config";
import { resolveIdentity } from "@/lib/platform/identity";
import { createPlatformServerClient } from "@/lib/platform/server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!platformConfigured()) return adminError("unavailable", "Plataforma ainda não configurada.", 503);
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  try {
    const supabase = await createPlatformServerClient();
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) return adminError("unauthorized", "Entre novamente para continuar.", 401);
    if ((await resolveIdentity(supabase, user.id)).kind !== "enpulse") {
      return adminError("forbidden", "Acesso reservado à equipe Enpulse.", 403);
    }
    const raw = await request.text();
    if (raw.length > 100) return adminError("invalid", "Informe um código de seis dígitos.", 422);
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { return adminError("invalid", "Informe um código de seis dígitos.", 422); }
    const codigo = typeof parsed === "object" && parsed !== null && "codigo" in parsed
      ? (parsed as { codigo: unknown }).codigo : null;
    if (typeof codigo !== "string" || !/^[0-9]{6}$/.test(codigo)) {
      return adminError("invalid", "Informe um código de seis dígitos.", 422);
    }
    const { data, error } = await supabase.schema(PLATFORM_SCHEMA)
      .rpc("verificar_codigo_interno", { p_codigo: codigo });
    if (error) return adminError("unavailable", "Não foi possível conferir o código agora.", 503);
    if (data === "verified") {
      return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
    }
    if (data === "locked") return adminError("locked", "Muitas tentativas. Aguarde 15 minutos e tente novamente.", 429);
    if (data === "invalid") return adminError("invalid", "Código incorreto. Tente novamente.", 422);
    if (data === "forbidden") return adminError("forbidden", "Acesso reservado à equipe Enpulse.", 403);
    return adminError("unavailable", "A Central ainda não foi configurada para acesso.", 503);
  } catch {
    return adminError("unavailable", "Não foi possível conferir seu acesso agora.", 503);
  }
}
