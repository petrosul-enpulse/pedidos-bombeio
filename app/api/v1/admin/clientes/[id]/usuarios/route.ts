import { createHash, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { activationUrl, credentialEmailConfigured, sendClientVerificationEmail, signInUrl, temporaryPassword, verificationLink } from "@/lib/platform/client-credentials";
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
  const recuperarCadastro = body?.recuperarCadastro === true;
  if (!uuidValue(clienteId) || !email || typeof papel !== "string" || !PAPEIS.has(papel) ||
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
  if (existingLink) return adminError("conflict", "Esta pessoa já está vinculada ao cliente. Edite ou reative o acesso.", 409);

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

  // Nao criar uma identidade se a entrega do link de confirmacao e impossivel.
  if (!credentialEmailConfigured()) {
    return adminError("unavailable", "Envio de e-mail de verificação ainda não configurado.", 503);
  }
  let redirectTo: string;
  try { redirectTo = activationUrl(); } catch {
    return adminError("unavailable", "URL pública de ativação inválida.", 503);
  }
  const senhaTemporaria = temporaryPassword();
  const provaSha256 = createHash("sha256").update(senhaTemporaria).digest("hex");
  const reservaId = randomUUID();
  let recoveredUserId: string | undefined;
  let recoveredConfirmed = false;
  if (recuperarCadastro) {
    for (let page = 1; page <= 10; page++) {
      const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) return adminError("unavailable", "Não foi possível localizar a conta pendente.", 503);
      const found = data.users.find((user) => user.email?.toLowerCase() === email);
      if (found) {
        recoveredUserId = found.id;
        recoveredConfirmed = Boolean(found.email_confirmed_at);
        break;
      }
      if (data.users.length < 1000) break;
    }
    if (!recoveredUserId) return adminError("not_found", "Não encontramos uma conta pendente com este e-mail.", 404);
    const [internal, customer, credential] = await Promise.all([
      auth.db.from("usuarios_enpulse").select("user_id").eq("user_id", recoveredUserId).maybeSingle(),
      auth.db.from("usuarios_cliente").select("user_id").eq("user_id", recoveredUserId).limit(1),
      auth.db.from("credenciais_cliente").select("user_id").eq("user_id", recoveredUserId).maybeSingle(),
    ]);
    if (internal.error || customer.error || credential.error) return adminError("unavailable", "Não foi possível conferir os vínculos pendentes.", 503);
    if (internal.data || customer.data?.length || credential.data) {
      return adminError("conflict", "Esta conta já possui um vínculo. Use a recuperação do acesso existente.", 409);
    }
  }
  let userId: string | undefined;
  let link: string;
  if (recoveredUserId) {
    userId = recoveredUserId;
    link = recoveredConfirmed ? signInUrl() : "";
  } else {
    const { data: generated, error: generateError } = await adminClient.auth.admin.generateLink({
      type: "signup", email, password: senhaTemporaria, options: { redirectTo },
    });
    if (generateError) return inviteError(generateError);
    userId = generated.user?.id;
    const hashedToken = generated.properties?.hashed_token;
    if (!userId || !hashedToken) {
      return adminError("unavailable", "O provedor não confirmou a criação da conta.", 503);
    }
    link = verificationLink(hashedToken, "signup");
  }

  const prepared = await auth.db.rpc("admin_preparar_credencial_cliente", {
    p_user_id: userId, p_email: email, p_cliente_id: clienteId, p_papel: papel,
    p_reserva_id: reservaId, p_prova_sha256: provaSha256,
  });
  if (prepared.error) {
    // Nao alterar Auth: outra reserva concorrente pode ter vencido a corrida.
    // Sem o vinculo, esta identidade nao le dados de negocio.
    return adminError("link_pending", "A conta foi criada, mas o vínculo não foi concluído. Revise o cadastro antes de tentar novamente.", 503);
  }

  if (recoveredUserId) {
    const updated = await adminClient.auth.admin.updateUserById(userId, {
      password: senhaTemporaria,
    });
    if (updated.error) {
      await auth.db.rpc("admin_marcar_credencial_cliente", {
        p_user_id: userId, p_estado: "falha", p_reserva_id: reservaId,
      });
      return adminError("unavailable", "Não foi possível preparar a conta pendente. O acesso permanece bloqueado.", 503);
    }
    if (!recoveredConfirmed) {
      const generated = await adminClient.auth.admin.generateLink({
        type: "magiclink", email, options: { redirectTo },
      });
      if (generated.error || generated.data.user?.id !== userId ||
        !generated.data.properties?.hashed_token) {
        await adminClient.auth.admin.updateUserById(userId, { password: temporaryPassword() });
        await auth.db.rpc("admin_marcar_credencial_cliente", {
          p_user_id: userId, p_estado: "falha", p_reserva_id: reservaId,
        });
        return adminError("unavailable", "Não foi possível gerar nova verificação. O acesso permanece bloqueado.", 503);
      }
      link = verificationLink(generated.data.properties.hashed_token, "magiclink");
    }
  }

  const delivered = await sendClientVerificationEmail(email, link, !recoveredConfirmed);
  if (!delivered) {
    await adminClient.auth.admin.updateUserById(userId, { password: temporaryPassword() });
    await auth.db.rpc("admin_marcar_credencial_cliente", {
      p_user_id: userId, p_estado: "falha", p_reserva_id: reservaId,
    });
    return adminError("delivery_failed", "Não foi possível enviar a verificação. A conta ficou bloqueada; contate o suporte.", 503);
  }
  const markerArgs = {
    p_user_id: userId, p_estado: "pendente", p_reserva_id: reservaId,
  };
  const marked = await auth.db.rpc("admin_marcar_credencial_cliente", markerArgs);
  let markerReady = !marked.error && marked.data === true;
  if (!markerReady) {
    const state = await adminClient.schema("enpulse_bombeio")
      .from("credenciais_cliente").select("estado,reserva_id")
      .eq("user_id", userId).maybeSingle();
    if (!state.error && state.data?.reserva_id === reservaId) {
      if (state.data.estado === "pendente") markerReady = true;
      else if (state.data.estado === "preparando") {
        const retried = await auth.db.rpc("admin_marcar_credencial_cliente", markerArgs);
        markerReady = !retried.error && retried.data === true;
      }
    }
  }
  if (!markerReady) {
    return adminError("link_pending", "A verificação foi enviada, mas o acesso continua bloqueado. Contate o suporte para conciliar a conta.", 503);
  }
  return NextResponse.json({
    usuario: prepared.data, senhaTemporaria,
    expiraEm: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  }, {
    status: 201,
    headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
  });
}
