import { NextResponse } from "next/server";
import { adminError, readAdminBody, requireSameOrigin, uuidValue } from "@/lib/platform/admin-server";
import { operacaoDatabaseError, requireOperacao } from "@/lib/platform/operacao-server";

export const runtime = "nodejs";

type Item = { id: string; volume_confirmado: string };

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const auth = await requireOperacao();
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const body = await readAdminBody(request);
  const itens = body?.itens;
  if (!uuidValue(id) || !body || typeof body.versao !== "number" ||
    !Number.isInteger(body.versao) || body.versao < 1 ||
    !Array.isArray(itens) || itens.length < 1 || itens.length > 100 ||
    !itens.every((item: unknown): item is Item => {
      if (!item || typeof item !== "object") return false;
      const candidate = item as Record<string, unknown>;
      return Boolean(uuidValue(candidate.id)) &&
        typeof candidate.volume_confirmado === "string" &&
        /^(?:0|[1-9]\d{0,8})(?:\.\d{1,3})?$/.test(candidate.volume_confirmado);
    }) ||
    (body.motivo != null && (typeof body.motivo !== "string" || body.motivo.length > 1000))) {
    return adminError("invalid", "Confirme todos os itens e confira os volumes.", 422);
  }
  if (new Set(itens.map((item: Item) => item.id)).size !== itens.length) {
    return adminError("invalid", "Há itens repetidos na decisão.", 422);
  }
  const { data, error } = await auth.db.rpc("confirmar_pedido_programado", {
    p_pedido_id: id, p_versao: body.versao, p_itens: itens,
    p_motivo: body.motivo ?? null,
  });
  if (error) return operacaoDatabaseError(error);
  return NextResponse.json({ pedido: data }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
