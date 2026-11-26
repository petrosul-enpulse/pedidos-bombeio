import { NextResponse } from "next/server";
import { limparCnpj, validarCnpj } from "@/lib/cnpj.mjs";
import { adminDatabaseError, adminError, readAdminBody, requireAdministrator, requireSameOrigin, uuidArray } from "@/lib/platform/admin-server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const auth = await requireAdministrator();
  if (!auth.ok) return auth.response;
  const body = await readAdminBody(request);
  const cnpj = limparCnpj(body?.cnpj);
  const razaoSocial = typeof body?.razaoSocial === "string" ? body.razaoSocial.trim() : "";
  const baseIds = uuidArray(body?.baseIds);
  if (!validarCnpj(cnpj) || razaoSocial.length < 2 || razaoSocial.length > 200 || !baseIds?.length) {
    return adminError("invalid", "Informe CNPJ válido, razão social e pelo menos uma base.", 422);
  }
  const { data, error } = await auth.db.rpc("admin_cadastrar_cliente", {
    p_cnpj: cnpj,
    p_razao_social: razaoSocial,
    p_base_ids: baseIds,
  });
  if (error) return adminDatabaseError(error);
  return NextResponse.json({ cliente: data }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
