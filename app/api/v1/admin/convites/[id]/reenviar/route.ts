import { NextResponse } from "next/server";
import { requireAdministrator, requireSameOrigin } from "@/lib/platform/admin-server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const auth = await requireAdministrator();
  if (!auth.ok) return auth.response;
  return NextResponse.json({
    codigo: "disabled", mensagem: "Convites por e-mail estão desativados. Crie ou redefina o acesso na Administração.",
  }, { status: 410, headers: { "Cache-Control": "no-store" } });
}
