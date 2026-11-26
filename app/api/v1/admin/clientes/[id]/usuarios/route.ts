import { NextResponse } from "next/server";
import { adminDatabaseError, adminError, createPlatformAdminClient, emailValue, inviteError, readAdminBody, requireAdministrator, requireSameOrigin, uuidValue } from "@/lib/platform/admin-server";

export const runtime = "nodejs";

const PAPEIS = new Set(["leitura", "solicitante"]);

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const auth = await requireAdministrator();
  if (!auth.ok) return auth.response;
  const { id: clienteId } = await params;
  const body = await readAdminBody(request);
  const email = emailValue(body?.email);
  const papel = body?.papel === undefined ? "solicitante" : body.papel;
  const vincularExistente = body?.vincularExistente === true;
  if (!uuidValue(clienteId) || !email || typeof papel !== "string" || !PAPEIS.has(papel) ||
    (body?.vincularExistente !== undefined && typeof body.vincularExistente !== "boolean")) {
    return adminError("invalid", "Confira cliente, e-mail e papel.", 422);
  }
  const { data: cliente, error: clienteError } = await auth.db.from("clientes")
    .select("id,ativo").eq("id", clienteId).maybeSingle();
  if (clienteError) return adminError("unavailable", "Não foi possível carregar o cliente.", 503);
  if (!cliente) return adminError("not_found", "Cliente não encontrado.", 404);
  if (!cliente.ativo) return adminError("rejected", "Reative o cliente antes de credenciar usuários.", 409);
  const { data: existingLink, error: linkError } = await auth.db.from("usuarios_cliente")
    .select("user_id").eq("cliente_id", clienteId).eq("email", email).maybeSingle();
  if (linkError) return adminError("unavailable", "Não foi possível conferir o cadastro.", 503);
  if (existingLink) return adminError("conflict", "Esta pessoa já está vinculada ao cliente. Edite ou reative o acesso.", 409);

  let adminClient: ReturnType<typeof createPlatformAdminClient>;
  try { adminClient = createPlatformAdminClient(); } catch {
    return adminError("unavailable", "Provisionamento de convites indisponível.", 503);
  }
  let userId: string | undefined;
  let invitedNow = false;
  if (vincularExistente) {
    for (let page = 1; page <= 10; page++) {
      const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) return adminError("unavailable", "Não foi possível verificar a conta existente.", 503);
      const found = data.users.find((user) => user.email?.toLowerCase() === email);
      if (found) {
        if (!found.email_confirmed_at) return adminError("rejected", "A conta existente ainda não confirmou o e-mail.", 409);
        userId = found.id;
        break;
      }
      if (data.users.length < 1000) break;
    }
    if (!userId) return adminError("not_found", "Não encontramos uma conta verificada com este e-mail.", 404);
    const { data: internal, error: internalError } = await auth.db.from("usuarios_enpulse")
      .select("user_id").eq("user_id", userId).maybeSingle();
    if (internalError) return adminError("unavailable", "Não foi possível conferir o acesso existente.", 503);
    if (internal) return adminError("conflict", "Uma conta interna Enpulse não pode ser vinculada como cliente.", 409);
  } else {
    const baseUrl = process.env.PLATFORM_PUBLIC_URL || new URL(request.url).origin;
    const { data, error } = await adminClient.auth.admin.inviteUserByEmail(email, {
      redirectTo: new URL("/acesso/ativar", baseUrl).toString(),
    });
    if (error) return inviteError(error);
    userId = data.user?.id;
    invitedNow = Boolean(userId);
  }
  if (!userId) return adminError("invite_failed", "O provedor não confirmou o convite.", 503);

  const { data, error } = await auth.db.rpc("admin_salvar_usuario_cliente", {
    p_user_id: userId,
    p_email: email,
    p_cliente_id: clienteId,
    p_papel: papel,
    p_ativo: true,
  });
  if (error) {
    if (invitedNow) return adminError("link_pending", "Convite enviado, mas o acesso não foi concluído. Tente novamente; se a pessoa já confirmou o e-mail, use Vincular conta existente verificada.", 503);
    return adminDatabaseError(error);
  }
  return NextResponse.json({ usuario: data }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
