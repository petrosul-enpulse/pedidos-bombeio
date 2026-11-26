import { NextResponse } from "next/server";
import { adminDatabaseError, adminError, readAdminBody, requireAdministrator, requireSameOrigin, uuidArray, uuidValue } from "@/lib/platform/admin-server";

export const runtime = "nodejs";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const auth = await requireAdministrator();
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!uuidValue(id)) return adminError("invalid", "Cliente inválido.", 422);
  const body = await readAdminBody(request);
  if (!body || (body.ativo !== undefined && typeof body.ativo !== "boolean") ||
    (body.baseIds !== undefined && uuidArray(body.baseIds) === null)) {
    return adminError("invalid", "Confira os dados do cliente.", 422);
  }
  const [{ data: cliente, error: clienteError }, { data: bases, error: basesError }] = await Promise.all([
    auth.db.from("clientes").select("id,ativo").eq("id", id).maybeSingle(),
    auth.db.from("clientes_bases").select("base_id,ativo").eq("cliente_id", id),
  ]);
  if (clienteError || basesError) return adminError("unavailable", "Não foi possível carregar o cliente.", 503);
  if (!cliente) return adminError("not_found", "Cliente não encontrado.", 404);
  const { data, error } = await auth.db.rpc("admin_atualizar_cliente", {
    p_cliente_id: id,
    p_ativo: body.ativo === undefined ? cliente.ativo : body.ativo,
    p_base_ids: body.baseIds === undefined ? (bases ?? []).filter((base) => base.ativo).map((base) => base.base_id) : uuidArray(body.baseIds),
  });
  if (error) return adminDatabaseError(error);
  return NextResponse.json({ cliente: data }, { headers: { "Cache-Control": "no-store" } });
}
