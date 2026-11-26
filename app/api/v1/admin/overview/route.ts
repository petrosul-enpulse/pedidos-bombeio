import { NextResponse } from "next/server";
import { adminError, requireAdministrator } from "@/lib/platform/admin-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAdministrator();
  if (!auth.ok) return auth.response;
  const { db } = auth;
  const [internos, acessos, clientes, clientesBases, usuarios, bases, convites] = await Promise.all([
    db.from("usuarios_enpulse").select("user_id,email,papel,ativo").order("email"),
    db.from("acessos_base").select("user_id,base_id,ativo"),
    db.from("clientes").select("id,cnpj,razao_social,ativo").order("razao_social"),
    db.from("clientes_bases").select("cliente_id,base_id,ativo"),
    db.from("usuarios_cliente").select("user_id,cliente_id,email,papel,ativo"),
    db.from("bases").select("id,nome,ativo").eq("ativo", true).order("nome"),
    db.from("convites_acesso").select("id,tipo,user_id,cliente_id,estado,ultimo_envio_em"),
  ]);
  if ([internos, acessos, clientes, clientesBases, usuarios, bases, convites].some((result) => result.error)) {
    return adminError("unavailable", "Não foi possível carregar os cadastros.", 503);
  }
  return NextResponse.json({
    integrantes: (internos.data ?? []).map((item) => ({
      id: item.user_id,
      email: item.email ?? "(sem e-mail no Auth)",
      papel: item.papel,
      ativo: item.ativo,
      baseIds: (acessos.data ?? []).filter((access) => access.user_id === item.user_id && access.ativo)
        .map((access) => access.base_id),
      convite: (convites.data ?? []).filter((invite) => invite.tipo === "interno" && invite.user_id === item.user_id)
        .map((invite) => ({ id: invite.id, estado: invite.estado, ultimoEnvioEm: invite.ultimo_envio_em }))[0] ?? null,
    })),
    clientes: (clientes.data ?? []).map((item) => ({
      id: item.id,
      cnpj: item.cnpj,
      razaoSocial: item.razao_social,
      ativo: item.ativo,
      baseIds: (clientesBases.data ?? []).filter((access) => access.cliente_id === item.id && access.ativo)
        .map((access) => access.base_id),
      usuarios: (usuarios.data ?? []).filter((user) => user.cliente_id === item.id).map((user) => ({
        id: user.user_id,
        email: user.email ?? "(sem e-mail no Auth)",
        papel: user.papel,
        ativo: user.ativo,
        convite: (convites.data ?? []).filter((invite) => invite.tipo === "cliente" && invite.user_id === user.user_id && invite.cliente_id === item.id)
          .map((invite) => ({ id: invite.id, estado: invite.estado, ultimoEnvioEm: invite.ultimo_envio_em }))[0] ?? null,
      })),
    })),
    bases: (bases.data ?? []).map((base) => ({ id: base.id, nome: base.nome })),
  }, { headers: { "Cache-Control": "private, no-store" } });
}
