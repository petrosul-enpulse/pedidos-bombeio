import { createHash, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { activationUrl, credentialEmailConfigured, sendClientVerificationEmail, signInUrl, temporaryPassword, verificationLink } from "@/lib/platform/client-credentials";
import { adminError, createPlatformAdminClient, requireAdministrator, requireSameOrigin, uuidValue } from "@/lib/platform/admin-server";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ id: string; userId: string }> }) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const auth = await requireAdministrator();
  if (!auth.ok) return auth.response;
  const { id: clienteId, userId } = await params;
  if (!uuidValue(clienteId) || !uuidValue(userId)) return adminError("invalid", "Usuário inválido.", 422);
  if (!credentialEmailConfigured()) return adminError("unavailable", "Envio de e-mail não configurado.", 503);
  try { activationUrl(); } catch { return adminError("unavailable", "URL pública de ativação inválida.", 503); }
  const [membership, credential] = await Promise.all([
    auth.db.from("usuarios_cliente").select("email").eq("user_id", userId)
      .eq("cliente_id", clienteId).maybeSingle(),
    auth.db.from("credenciais_cliente").select("estado,cliente_id,invalidada_em")
      .eq("user_id", userId).maybeSingle(),
  ]);
  if (membership.error || credential.error) return adminError("unavailable", "Não foi possível conferir o cadastro.", 503);
  if (!membership.data || !credential.data || credential.data.cliente_id !== clienteId) {
    return adminError("not_found", "Credencial do cliente não encontrada.", 404);
  }
  if (!(["preparando", "falha", "vencida"] as string[]).includes(credential.data.estado)) {
    return adminError("conflict", "Esta credencial não precisa de reemissão.", 409);
  }
  let adminClient: ReturnType<typeof createPlatformAdminClient>;
  try { adminClient = createPlatformAdminClient(); } catch {
    return adminError("unavailable", "Provisionamento indisponível.", 503);
  }
  const { data: authUser, error: authError } = await adminClient.auth.admin.getUserById(userId);
  const email = membership.data.email;
  if (authError || !authUser.user || authUser.user.email?.toLowerCase() !== email) {
    return adminError("conflict", "Identidade e cadastro não conferem. Contate o suporte.", 409);
  }
  const db = adminClient.schema("enpulse_bombeio");
  if (credential.data.estado === "preparando") {
    const stale = await db.rpc("reconciliar_credencial_preparando", {
      p_user_id: userId,
    });
    if (stale.error) return adminError("unavailable", "Não foi possível reconciliar o cadastro.", 503);
    if (stale.data !== true) return adminError("conflict", "Aguarde cinco minutos para recuperar uma criação em andamento.", 409);
  }
  // Uma falha de envio ou um vencimento tambem podem chegar aqui antes do
  // trabalhador. Invalide a senha antiga no Auth antes de reativar o vinculo.
  if (credential.data.estado === "preparando" || !credential.data.invalidada_em) {
    const invalidated = await adminClient.auth.admin.updateUserById(userId, {
      password: temporaryPassword(),
    });
    if (invalidated.error) return adminError("unavailable", "Não foi possível invalidar a credencial anterior.", 503);
    const confirmed = await db.rpc("confirmar_credencial_invalidada", {
      p_user_id: userId,
    });
    if (confirmed.error || confirmed.data !== true) {
      return adminError("unavailable", "A invalidação ainda não foi confirmada. Tente novamente mais tarde.", 503);
    }
  }
  const reservaId = randomUUID();
  const senhaTemporaria = temporaryPassword();
  const provaSha256 = createHash("sha256").update(senhaTemporaria).digest("hex");
  const prepared = await auth.db.rpc("admin_reemitir_credencial_cliente", {
    p_user_id: userId, p_cliente_id: clienteId, p_reserva_id: reservaId,
    p_prova_sha256: provaSha256,
  });
  if (prepared.error) return adminError("conflict", "Esta credencial já está sendo reemitida ou o cliente está indisponível.", 409);
  const changed = await adminClient.auth.admin.updateUserById(userId, { password: senhaTemporaria });
  if (changed.error) {
    await auth.db.rpc("admin_marcar_credencial_cliente", {
      p_user_id: userId, p_estado: "falha", p_reserva_id: reservaId,
    });
    return adminError("unavailable", "Não foi possível reemitir a senha.", 503);
  }
  let link: string;
  if (authUser.user.email_confirmed_at) {
    link = signInUrl();
  } else {
    const generated = await adminClient.auth.admin.generateLink({
      type: "magiclink", email, options: { redirectTo: activationUrl() },
    });
    if (generated.error || generated.data.user?.id !== userId ||
      !generated.data.properties?.hashed_token) {
      await adminClient.auth.admin.updateUserById(userId, { password: temporaryPassword() });
      await auth.db.rpc("admin_marcar_credencial_cliente", {
        p_user_id: userId, p_estado: "falha", p_reserva_id: reservaId,
      });
      return adminError("unavailable", "Não foi possível gerar nova verificação. A conta permanece bloqueada.", 503);
    }
    link = verificationLink(generated.data.properties.hashed_token, "magiclink");
  }
  const delivered = await sendClientVerificationEmail(email, link, !authUser.user.email_confirmed_at);
  if (!delivered) {
    await adminClient.auth.admin.updateUserById(userId, { password: temporaryPassword() });
    await auth.db.rpc("admin_marcar_credencial_cliente", {
      p_user_id: userId, p_estado: "falha", p_reserva_id: reservaId,
    });
    return adminError("delivery_failed", "Não foi possível entregar o e-mail. A conta permanece bloqueada.", 503);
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
    return adminError("unavailable", "O e-mail foi enviado, mas a conta permanece bloqueada. Contate o suporte.", 503);
  }
  return NextResponse.json({ senhaTemporaria,
    expiraEm: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  }, { headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}
