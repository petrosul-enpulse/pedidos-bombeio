import { NextResponse } from "next/server";
import { adminDatabaseError, adminError, readAdminBody, requireAdministrator,
  requireSameOrigin, uuidArray, uuidValue } from "@/lib/platform/admin-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  const auth = await requireAdministrator();
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!uuidValue(id)) return adminError("invalid", "Distribuidora inválida.", 422);
  const [{ data: cliente, error: clienteError }, produtos, vinculos] = await Promise.all([
    auth.db.from("clientes").select("id,razao_social").eq("id", id).maybeSingle(),
    auth.db.from("produtos").select("id,codigo,nome,unidade,ordem")
      .eq("ativo", true).order("ordem"),
    auth.db.from("clientes_produtos").select("produto_id")
      .eq("cliente_id", id).eq("ativo", true),
  ]);
  if (clienteError || produtos.error || vinculos.error) {
    return adminError("unavailable", "Não foi possível consultar os produtos da distribuidora.", 503);
  }
  if (!cliente) return adminError("not_found", "Distribuidora não encontrada.", 404);
  const produtosAtivos = produtos.data ?? [];
  const idsAtivos = new Set(produtosAtivos.map((produto) => produto.id));
  return NextResponse.json({
    cliente: { id: cliente.id, razaoSocial: cliente.razao_social },
    produtos: produtosAtivos.map((produto) => ({
      id: produto.id, codigo: produto.codigo, nome: produto.nome,
      unidade: produto.unidade,
    })),
    produtoIds: (vinculos.data ?? []).map((vinculo) => vinculo.produto_id)
      .filter((produtoId) => idsAtivos.has(produtoId)),
  }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PATCH(request: Request, { params }: Context) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const auth = await requireAdministrator();
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const body = await readAdminBody(request);
  const produtoIds = uuidArray(body?.produtoIds);
  if (!uuidValue(id) || !body || produtoIds === null) {
    return adminError("invalid", "Confira a distribuidora e os produtos selecionados.", 422);
  }
  const { data, error } = await auth.db.rpc("admin_configurar_produtos_cliente", {
    p_cliente_id: id, p_produto_ids: produtoIds,
  });
  if (error) return adminDatabaseError(error);
  return NextResponse.json({ escopo: data }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
