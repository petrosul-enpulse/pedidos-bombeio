import { NextResponse } from "next/server";
import { temporaryPassword } from "@/lib/platform/client-credentials";
import { adminDatabaseError, adminError, createAccountError, createPlatformAdminClient, emailValue, readAdminBody, requireAdministrator, requireSameOrigin, uuidValue } from "@/lib/platform/admin-server";

export const runtime = "nodejs";
const validPassword = (value: unknown) => typeof value === "string" && value.length >= 1 &&
  value.length <= 128 && !/[\x00-\x1f\x7f]/.test(value);

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const auth = await requireAdministrator();
  if (!auth.ok) return auth.response;
  const { id: clienteId } = await params;
  const body = await readAdminBody(request);
  const email = emailValue(body?.email);
  const papel = "solicitante";
  const senhaDefinida = body?.senha;
  const vincularExistente = body?.vincularExistente === true;
  const recuperarCadastro = body?.recuperarCadastro === true;
  if (!uuidValue(clienteId) || !email || body?.papel !== undefined ||
    (senhaDefinida !== undefined && !validPassword(senhaDefinida)) ||
    (vincularExistente && senhaDefinida !== undefined) ||
    (body?.vincularExistente !== undefined && typeof body.vincularExistente !== "boolean") ||
    (body?.recuperarCadastro !== undefined && typeof body.recuperarCadastro !== "boolean") ||
    (vincularExistente && recuperarCadastro)) {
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
  if (existingLink) return adminError("conflict", "Esta pessoa já está vinculada ao cliente. Use Redefinir senha ou edite o acesso.", 409);

  let adminClient: ReturnType<typeof createPlatformAdminClient>;
  try { adminClient = createPlatformAdminClient(); } catch {
    return adminError("unavailable", "Provisionamento de contas indisponível.", 503);
  }
  if (vincularExistente) {
    let userId: string | undefined;
    for (let page = 1; page <= 10; page++) {
      const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) return adminError("unavailable", "Não foi possível verificar a conta existente.", 503);
      const found = data.users.find((user) => user.email?.toLowerCase() === email);
      if (found) {
        if (!found.email_confirmed_at) return adminError("rejected", "A conta existente não está habilitada. Recupere o cadastro pendente.", 409);
        userId = found.id;
        break;
      }
      if (data.users.length < 1000) break;
    }
    if (!userId) return adminError("not_found", "Não encontramos uma conta ativa com este e-mail.", 404);
    const { data: internal, error: internalError } = await auth.db.from("usuarios_enpulse")
      .select("user_id").eq("user_id", userId).maybeSingle();
    if (internalError) return adminError("unavailable", "Não foi possível conferir o acesso existente.", 503);
    if (internal) return adminError("conflict", "Uma conta interna Enpulse não pode ser vinculada como cliente.", 409);
    const { data: established, error: establishedError } = await auth.db.from("usuarios_cliente")
      .select("cliente_id").eq("user_id", userId).eq("ativo", true).limit(1);
    if (establishedError) return adminError("unavailable", "Não foi possível conferir os vínculos existentes.", 503);
    if (!established?.length) return adminError("conflict", "Esta conta ainda não representa um cliente ativo. Use Recuperar cadastro pendente.", 409);
    const { data, error } = await auth.db.rpc("admin_salvar_usuario_cliente", {
      p_user_id: userId, p_email: email, p_cliente_id: clienteId,
      p_papel: papel, p_ativo: true,
    });
    if (error) return adminDatabaseError(error);
    return NextResponse.json({ usuario: data }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
  }

  // A senha só existe neste request e no Supabase Auth. Não há envio de e-mail.
  const senhaInicial = typeof senhaDefinida === "string" ? senhaDefinida : temporaryPassword();
  let userId: string;
  if (recuperarCadastro) {
    let recoveredUserId: string | undefined;
    for (let page = 1; page <= 10; page++) {
      const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) return adminError("unavailable", "Não foi possível localizar a conta pendente.", 503);
      const found = data.users.find((user) => user.email?.toLowerCase() === email);
      if (found) {
        if (found.app_metadata?.enpulse_bombeio !== true) {
          return adminError("conflict", "Esta identidade não foi criada pelo portal Enpulse. Contate o suporte antes de vinculá-la.", 409);
        }
        recoveredUserId = found.id;
        break;
      }
      if (data.users.length < 1000) break;
    }
    if (!recoveredUserId) return adminError("not_found", "Não encontramos uma conta pendente com este e-mail.", 404);
    const [internal, customer] = await Promise.all([
      auth.db.from("usuarios_enpulse").select("user_id").eq("user_id", recoveredUserId).maybeSingle(),
      auth.db.from("usuarios_cliente").select("user_id").eq("user_id", recoveredUserId).limit(1),
    ]);
    if (internal.error || customer.error) return adminError("unavailable", "Não foi possível conferir os vínculos pendentes.", 503);
    if (internal.data || customer.data?.length) {
      return adminError("conflict", "Esta conta já possui um vínculo. Use a redefinição de senha do cadastro existente.", 409);
    }
    const updated = await adminClient.auth.admin.updateUserById(recoveredUserId, {
      password: senhaInicial, email_confirm: true,
    });
    if (updated.error) return adminError("unavailable", "Não foi possível recuperar a conta pendente.", 503);
    userId = recoveredUserId;
  } else {
    const { data: created, error: createError } = await adminClient.auth.admin.createUser({
      email, password: senhaInicial, email_confirm: true,
      app_metadata: { enpulse_bombeio: true },
    });
    if (createError) return createAccountError(createError);
    if (!created.user?.id || created.user.email?.toLowerCase() !== email) {
      return adminError("unavailable", "O provedor não confirmou a criação da conta.", 503);
    }
    userId = created.user.id;
  }
  const { data, error } = await auth.db.rpc("admin_salvar_usuario_cliente", {
    p_user_id: userId, p_email: email, p_cliente_id: clienteId,
    p_papel: papel, p_ativo: true,
  });
  if (error) {
    // A identidade fica sem acesso aos dados e pode ser recuperada pelo administrador.
    return adminError("link_pending", "A conta foi criada, mas o vínculo não foi concluído. Use Recuperar cadastro pendente.", 503);
  }
  return NextResponse.json({ usuario: data, senhaInicial }, {
    status: 201,
    headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
  });
}
