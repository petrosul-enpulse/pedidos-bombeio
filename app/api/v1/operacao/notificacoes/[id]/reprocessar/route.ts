import { NextResponse } from "next/server";
import { adminError, requireSameOrigin } from "@/lib/platform/admin-server";
import { operacaoDatabaseError, requireOperacao } from "@/lib/platform/operacao-server";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const auth = await requireOperacao();
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) return adminError("invalid", "Notificação inválida.", 422);
  const { data, error } = await auth.db.rpc("reprocessar_notificacao", { p_id: Number(id) });
  if (error) return operacaoDatabaseError(error);
  return NextResponse.json({ notificacao: data }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
