import { NextRequest, NextResponse } from "next/server";
import { platformConfigured } from "@/lib/platform/config";
import { createPlatformServerClient } from "@/lib/platform/server";

export const dynamic = "force-dynamic";

/** A leitura do link nunca consome o token: filtros de e-mail podem abrir GETs. */
export async function GET(request: NextRequest) {
  const confirmation = new URL("/acesso/confirmar", request.url);
  for (const key of ["code", "sb_flow_id", "token_hash", "type", "fluxo"]) {
    const value = request.nextUrl.searchParams.get(key);
    if (value) confirmation.searchParams.set(key, value);
  }
  const response = NextResponse.redirect(confirmation);
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}

export async function POST(request: NextRequest) {
  const invalid = () => NextResponse.json({ codigo: "invalid_link" }, {
    status: 422, headers: { "Cache-Control": "private, no-store" },
  });
  if (!platformConfigured()) return invalid();
  if (request.headers.get("origin") !== request.nextUrl.origin) return invalid();
  let body: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 10_000) return invalid();
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return invalid();
    body = parsed as Record<string, unknown>;
  } catch { return invalid(); }
  const code = typeof body.code === "string" ? body.code : null;
  const flowId = typeof body.sb_flow_id === "string" ? body.sb_flow_id : null;
  const tokenHash = typeof body.token_hash === "string" ? body.token_hash : null;
  const kind = body.type;
  const clientFlow = body.fluxo === "cliente";
  const supabase = await createPlatformServerClient();
  try {
    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(
        code, flowId ? { flowId } : undefined,
      );
      if (error) return invalid();
    } else if (tokenHash && (kind === "invite" || kind === "recovery" ||
      (clientFlow && (kind === "signup" || kind === "magiclink")))) {
      const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: kind });
      if (error) return invalid();
    } else return invalid();
    if (clientFlow) {
      // O link confirma o e-mail. O acesso exige a senha temporaria separada.
      const { error } = await supabase.auth.signOut();
      if (error) return invalid();
    }
  } catch { return invalid(); }
  return NextResponse.json({
    destino: clientFlow ? "/acesso?conta=confirmada" : "/acesso/definir-senha",
  }, { headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}
