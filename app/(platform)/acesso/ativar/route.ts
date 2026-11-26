import { NextRequest, NextResponse } from "next/server";
import { platformConfigured } from "@/lib/platform/config";
import { createPlatformServerClient } from "@/lib/platform/server";

export const dynamic = "force-dynamic";

/** Complete an invitation or recovery link and store the session in SSR cookies. */
export async function GET(request: NextRequest) {
  const invalid = () => NextResponse.redirect(new URL("/acesso?erro=link", request.url));
  if (!platformConfigured()) return invalid();

  const code = request.nextUrl.searchParams.get("code");
  const flowId = request.nextUrl.searchParams.get("sb_flow_id");
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const kind = request.nextUrl.searchParams.get("type");
  const supabase = await createPlatformServerClient();

  try {
    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(
        code,
        flowId ? { flowId } : undefined,
      );
      if (error) return invalid();
    } else if (tokenHash && (kind === "invite" || kind === "recovery")) {
      const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: kind });
      if (error) return invalid();
    } else {
      return invalid();
    }
  } catch {
    return invalid();
  }

  const response = NextResponse.redirect(new URL("/acesso/definir-senha", request.url));
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
