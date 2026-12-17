import { NextResponse } from "next/server";
import { temporaryPassword } from "@/lib/platform/client-credentials";
import { adminError, createPlatformAdminClient, requireAdministrator, requireSameOrigin, uuidValue } from "@/lib/platform/admin-server";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ id: string; userId: string }> }) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const auth = await requireAdministrator();
  if (!auth.ok) return auth.response;
  const { id: clienteId, userId } = await params;
  if (!uuidValue(clienteId) || !uuidValue(userId)) return adminError("invalid", "Usuário inválido.", 422);
  const [membership, cliente, internal] = await Promise.all([
    auth.db.from("usuarios_cliente").select("email,ativo").eq("user_id", userId)
      .eq("cliente_id", clienteId).maybeSingle(),
    auth.db.from("clientes").select("ativo").eq("id", clienteId).maybeSingle(),
    auth.db.from("usuarios_enpulse").select("user_id").eq("user_id", userId).maybeSingle(),
  ]);
  if (membership.error || cliente.error || internal.error) {
    return adminError("unavailable", "Não foi possível conferir o cadastro.", 503);
  }
  if (!membership.data || !cliente.data) return adminError("not_found", "Usuário do cliente não encontrado.", 404);
  if (!membership.data.ativo || !cliente.data.ativo || internal.data) {
    return adminError("conflict", "Reative o cliente e o usuário antes de redefinir a senha.", 409);
  }
  let adminClient: ReturnType<typeof createPlatformAdminClient>;
  try { adminClient = createPlatformAdminClient(); } catch {
    return adminError("unavailable", "Provisionamento indisponível.", 503);
  }
  const { data: authUser, error: authError } = await adminClient.auth.admin.getUserById(userId);
  if (authError || !authUser.user || authUser.user.email?.toLowerCase() !== membership.data.email) {
    return adminError("conflict", "Identidade e cadastro não conferem. Contate o suporte.", 409);
  }
  const senhaInicial = temporaryPassword();
  const changed = await adminClient.auth.admin.updateUserById(userId, {
    password: senhaInicial, email_confirm: true,
  });
  if (changed.error) return adminError("unavailable", "Não foi possível redefinir a senha.", 503);
  const audited = await auth.db.rpc("admin_registrar_redefinicao_senha_cliente", {
    p_user_id: userId, p_cliente_id: clienteId,
  });
  if (audited.error || audited.data !== true) {
    return adminError("unavailable", "A senha foi redefinida, mas a auditoria falhou. Repita a redefinição para gerar uma nova senha.", 503);
  }
  return NextResponse.json({ senhaInicial }, {
    headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
  });
}
