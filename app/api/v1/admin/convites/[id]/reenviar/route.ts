import { NextResponse } from "next/server";
import { adminError, createPlatformAdminClient, inviteError, requireAdministrator, requireSameOrigin } from "@/lib/platform/admin-server";

export const runtime = "nodejs";

type ReservedInvite = { id: number; user_id: string; email: string; tipo: string; ultimo_envio_em: string };

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const auth = await requireAdministrator();
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const inviteId = Number(id);
  if (!Number.isSafeInteger(inviteId) || inviteId <= 0) return adminError("invalid", "Convite inválido.", 422);
  const { data: prior, error: priorError } = await auth.db.from("convites_acesso")
    .select("user_id,tipo").eq("id", inviteId).maybeSingle();
  if (priorError) return adminError("unavailable", "Não foi possível conferir o convite.", 503);
  if (!prior) return adminError("not_found", "Convite não encontrado.", 404);
  if (prior.tipo === "cliente") {
    const { data: credential, error: credentialError } = await auth.db
      .from("credenciais_cliente").select("user_id")
      .eq("user_id", prior.user_id).maybeSingle();
    if (credentialError) return adminError("unavailable", "Não foi possível conferir a credencial.", 503);
    if (credential) return adminError("conflict", "Use Reemitir senha temporária no cadastro do cliente.", 409);
  }
  let adminClient: ReturnType<typeof createPlatformAdminClient>;
  let callbackUrl: string;
  try {
    adminClient = createPlatformAdminClient();
    callbackUrl = new URL("/acesso/ativar", process.env.PLATFORM_PUBLIC_URL || new URL(request.url).origin).toString();
  } catch {
    return adminError("unavailable", "Provisionamento de convites indisponível.", 503);
  }

  // A reserva transacional ocorre antes do provedor de e-mail para impedir dois
  // reenvios concorrentes do mesmo convite. Uma falha de entrega mantém cooldown.
  const { data, error } = await auth.db.rpc("admin_reservar_reenvio_convite", { p_convite_id: inviteId });
  if (error) {
    if (error.code === "42501") return adminError("forbidden", "Este convite não pode ser reenviado.", 403);
    if (error.code === "22023" && error.message.includes("Aguarde 60 segundos")) {
      return NextResponse.json({ codigo: "rate_limited", mensagem: "Aguarde um minuto antes de reenviar." },
        { status: 429, headers: { "Retry-After": "60", "Cache-Control": "no-store" } });
    }
    if (error.code === "22023") return adminError("conflict", "Este convite não está pendente ou não foi encontrado.", 409);
    return adminError("unavailable", "Não foi possível conferir o convite.", 503);
  }
  const invite = data as ReservedInvite;
  if (!invite?.email || !invite?.user_id) return adminError("unavailable", "Dados do convite incompletos.", 503);
  const { data: resent, error: resendError } = await adminClient.auth.admin.inviteUserByEmail(invite.email, {
    redirectTo: callbackUrl,
  });
  if (resendError) return inviteError(resendError);
  if (resent.user?.id !== invite.user_id) {
    return adminError("unavailable", "O provedor retornou uma identidade diferente. Contate o suporte.", 503);
  }
  return NextResponse.json({ id: invite.id, estado: "pendente", ultimoEnvioEm: invite.ultimo_envio_em },
    { headers: { "Cache-Control": "no-store" } });
}
