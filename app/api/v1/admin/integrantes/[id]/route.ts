import { NextResponse } from "next/server";
import { adminDatabaseError, adminError, readAdminBody, requireAdministrator, requireSameOrigin, uuidArray, uuidValue } from "@/lib/platform/admin-server";

export const runtime = "nodejs";

const PAPEIS = new Set(["leitura", "operador", "gestor", "administrador"]);

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const auth = await requireAdministrator();
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!uuidValue(id)) return adminError("invalid", "Integrante inválido.", 422);
  const body = await readAdminBody(request);
  if (!body || (body.papel !== undefined && (typeof body.papel !== "string" || !PAPEIS.has(body.papel))) ||
    (body.ativo !== undefined && typeof body.ativo !== "boolean") ||
    (body.baseIds !== undefined && uuidArray(body.baseIds) === null)) {
    return adminError("invalid", "Confira os dados do integrante.", 422);
  }
  const [{ data: integrante, error: integranteError }, { data: bases, error: basesError }] = await Promise.all([
    auth.db.from("usuarios_enpulse").select("user_id,email,papel,ativo").eq("user_id", id).maybeSingle(),
    auth.db.from("acessos_base").select("base_id,ativo").eq("user_id", id),
  ]);
  if (integranteError || basesError) return adminError("unavailable", "Não foi possível carregar o integrante.", 503);
  if (!integrante) return adminError("not_found", "Integrante não encontrado.", 404);
  const papel = body.papel === undefined ? integrante.papel : body.papel as string;
  const baseIds = body.baseIds === undefined ? (bases ?? []).filter((base) => base.ativo).map((base) => base.base_id) : uuidArray(body.baseIds);
  if (papel !== "administrador" && !baseIds?.length) return adminError("invalid", "Selecione ao menos uma base.", 422);
  const { data, error } = await auth.db.rpc("admin_salvar_integrante", {
    p_user_id: id,
    p_email: integrante.email,
    p_papel: papel,
    p_ativo: body.ativo === undefined ? integrante.ativo : body.ativo,
    p_base_ids: baseIds,
  });
  if (error) return adminDatabaseError(error);
  return NextResponse.json({ integrante: data }, { headers: { "Cache-Control": "no-store" } });
}
