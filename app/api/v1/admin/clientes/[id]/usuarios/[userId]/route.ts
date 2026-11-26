import { NextResponse } from "next/server";
import { adminDatabaseError, adminError, readAdminBody, requireAdministrator, requireSameOrigin, uuidValue } from "@/lib/platform/admin-server";

export const runtime = "nodejs";

const PAPEIS = new Set(["leitura", "solicitante"]);

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; userId: string }> }) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const auth = await requireAdministrator();
  if (!auth.ok) return auth.response;
  const { id: clienteId, userId } = await params;
  const body = await readAdminBody(request);
  if (!uuidValue(clienteId) || !uuidValue(userId) || !body ||
    (body.ativo !== undefined && typeof body.ativo !== "boolean") ||
    (body.papel !== undefined && (typeof body.papel !== "string" || !PAPEIS.has(body.papel)))) {
    return adminError("invalid", "Confira os dados do usuário.", 422);
  }
  const { data: member, error: memberError } = await auth.db.from("usuarios_cliente")
    .select("user_id,cliente_id,email,papel,ativo").eq("user_id", userId).eq("cliente_id", clienteId).maybeSingle();
  if (memberError) return adminError("unavailable", "Não foi possível carregar o usuário.", 503);
  if (!member) return adminError("not_found", "Usuário não encontrado neste cliente.", 404);
  const { data, error } = await auth.db.rpc("admin_salvar_usuario_cliente", {
    p_user_id: userId,
    p_email: member.email,
    p_cliente_id: clienteId,
    p_papel: body.papel === undefined ? member.papel : body.papel,
    p_ativo: body.ativo === undefined ? member.ativo : body.ativo,
  });
  if (error) return adminDatabaseError(error);
  return NextResponse.json({ usuario: data }, { headers: { "Cache-Control": "no-store" } });
}
