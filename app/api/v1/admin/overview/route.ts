import { NextResponse } from "next/server";
import { adminError, requireAdministrator } from "@/lib/platform/admin-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAdministrator();
  if (!auth.ok) return auth.response;
  const { db } = auth;
  const [internos, acessos, clientes, clientesBases, usuarios, bases, convites, eventos, credenciais] = await Promise.all([
    db.from("usuarios_enpulse").select("user_id,email,papel,ativo").order("email"),
    db.from("acessos_base").select("user_id,base_id,ativo"),
    db.from("clientes").select("id,cnpj,razao_social,ativo").order("razao_social"),
    db.from("clientes_bases").select("cliente_id,base_id,ativo"),
    db.from("usuarios_cliente").select("user_id,cliente_id,email,papel,ativo"),
    db.from("bases").select("id,nome,ativo").eq("ativo", true).order("nome"),
    db.from("convites_acesso").select("id,tipo,user_id,cliente_id,email,estado,ultimo_envio_em"),
    db.from("eventos_administrativos")
      .select("id,tipo,origem,ator_id,alvo_user_id,cliente_id,criado_em")
      .order("criado_em", { ascending: false }).limit(50),
    db.from("credenciais_cliente").select("user_id,estado,expira_em"),
  ]);
  if ([internos, acessos, clientes, clientesBases, usuarios, bases, convites, eventos, credenciais].some((result) => result.error)) {
    return adminError("unavailable", "Não foi possível carregar os cadastros.", 503);
  }
  const emails = new Map<string, string>();
  for (const item of internos.data ?? []) if (item.email) emails.set(item.user_id, item.email);
  for (const item of usuarios.data ?? []) if (item.email) emails.set(item.user_id, item.email);
  for (const item of convites.data ?? []) if (item.email && !emails.has(item.user_id)) emails.set(item.user_id, item.email);
  const clienteNames = new Map((clientes.data ?? []).map((item) => [item.id, item.razao_social]));
  const personLabel = (id: string | null) => id ? emails.get(id) ?? `Usuário ${id.slice(0, 8)}` : null;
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
        credencial: (credenciais.data ?? []).filter((credential) => credential.user_id === user.user_id)
          .map((credential) => ({ estado: credential.estado, expiraEm: credential.expira_em }))[0] ?? null,
      })),
    })),
    bases: (bases.data ?? []).map((base) => ({ id: base.id, nome: base.nome })),
    eventos: (eventos.data ?? []).map((event) => ({
      id: event.id,
      tipo: event.tipo,
      criadoEm: event.criado_em,
      ator: event.origem === "bootstrap" ? "Bootstrap controlado" : personLabel(event.ator_id) ?? "Ator indisponível",
      alvo: personLabel(event.alvo_user_id),
      cliente: event.cliente_id ? clienteNames.get(event.cliente_id) ?? "Distribuidora indisponível" : null,
    })),
  }, { headers: { "Cache-Control": "private, no-store" } });
}
