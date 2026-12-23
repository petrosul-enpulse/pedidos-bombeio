import { after, NextResponse } from "next/server";
import { processarParecer } from "@/lib/platform/parecer-worker.mjs";
import { PLATFORM_SCHEMA, platformConfigured } from "@/lib/platform/config";
import { resolveIdentity } from "@/lib/platform/identity";
import { validIdempotencyKey } from "@/lib/platform/order";
import {
  mapProgrammedOrder, parseProgrammedOrder, programmedOrderError, validUuid,
} from "@/lib/platform/programmed-order";
import { createPlatformServerClient } from "@/lib/platform/server";

export const runtime = "nodejs";

const json = (body: unknown, status: number) => NextResponse.json(body, {
  status, headers: { "Cache-Control": "private, no-store" },
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!platformConfigured()) return json({ codigo: "unavailable", mensagem: "Plataforma ainda não configurada." }, 503);
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return json({ codigo: "forbidden", mensagem: "Origem não autorizada." }, 403);
  }
  const { id } = await params;
  const key = request.headers.get("Idempotency-Key");
  if (!validUuid(id) || !validIdempotencyKey(key)) {
    return json({ codigo: "invalid", mensagem: "Pedido ou chave de tentativa inválidos." }, 422);
  }
  let body: unknown;
  try {
    const raw = await request.text();
    if (raw.length > 30_000) throw new Error("oversize");
    body = JSON.parse(raw);
  } catch {
    return json({ codigo: "invalid", mensagem: "JSON inválido ou muito grande." }, 400);
  }
  const order = parseProgrammedOrder(body);
  if (!order) return json({ codigo: "invalid", mensagem: "Confira programação, cliente, datas e volumes." }, 422);
  const supabase = await createPlatformServerClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return json({ codigo: "unauthorized", mensagem: "Entre novamente." }, 401);
  try {
    const identity = await resolveIdentity(supabase, user.id);
    if (identity.kind !== "cliente" || !identity.clienteIds.includes(order.cliente_id)) {
      return json({ codigo: "forbidden", mensagem: "Cliente não autorizado." }, 403);
    }
  } catch {
    return json({ codigo: "unavailable", mensagem: "Não foi possível conferir seu acesso." }, 503);
  }
  const { data, error } = await supabase.schema(PLATFORM_SCHEMA)
    .rpc("criar_pedido_programado", {
      p_programacao_id: order.programacao_id,
      p_cliente_id: order.cliente_id,
      p_chave_idempotencia: key,
      p_itens: order.itens,
      p_pedido_substituido_id: id,
    });
  if (error) {
    const mapped = programmedOrderError(error);
    return json(mapped.body, mapped.status);
  }
  if (!data || typeof data !== "object") return json({ codigo: "unavailable", mensagem: "O banco não confirmou o reenvio." }, 503);
  if (typeof data.id === "string") {
    const pedidoId = data.id;
    after(async () => { await processarParecer(pedidoId); });
  }
  return json({ pedido: mapProgrammedOrder(data as Record<string, unknown>) }, 201);
}
