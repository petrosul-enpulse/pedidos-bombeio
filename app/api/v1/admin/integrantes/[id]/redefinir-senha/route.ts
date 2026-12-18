import { NextResponse } from "next/server";
import { temporaryPassword } from "@/lib/platform/client-credentials";
import { adminError, createPlatformAdminClient, requireAdministrator, requireSameOrigin, uuidValue } from "@/lib/platform/admin-server";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const auth = await requireAdministrator();
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!uuidValue(id)) return adminError("invalid", "Integrante inválido.", 422);

  const [{ data: membership, error: membershipError }, { data: customer, error: customerError }] = await Promise.all([
    auth.db.from("usuarios_enpulse").select("email,ativo").eq("user_id", id).maybeSingle(),
    auth.db.from("usuarios_cliente").select("user_id").eq("user_id", id).limit(1),
  ]);
  if (membershipError || customerError) return adminError("unavailable", "Não foi possível conferir o acesso.", 503);
  if (!membership?.ativo) return adminError("conflict", "Reative o integrante antes de redefinir a senha.", 409);
  if (customer?.length) return adminError("conflict", "Esta identidade também pertence a um cliente.", 409);

  let adminClient: ReturnType<typeof createPlatformAdminClient>;
  try { adminClient = createPlatformAdminClient(); } catch {
    return adminError("unavailable", "Provisionamento de contas indisponível.", 503);
  }
  const { data: authUser, error: authError } = await adminClient.auth.admin.getUserById(id);
  if (authError || !authUser.user || authUser.user.email?.trim().toLowerCase() !== membership.email) {
    return adminError("conflict", "Identidade e cadastro não conferem. Contate o suporte.", 409);
  }
  const senhaInicial = temporaryPassword();
  const changed = await adminClient.auth.admin.updateUserById(id, {
    password: senhaInicial, email_confirm: true,
  });
  if (changed.error) return adminError("unavailable", "Não foi possível redefinir a senha.", 503);

  const audit = await auth.db.rpc("admin_registrar_redefinicao_senha_interna", { p_user_id: id });
  if (audit.error || audit.data !== true) {
    return adminError("unavailable", "A senha foi alterada, mas a revogação das sessões falhou. Repita a redefinição para gerar uma nova senha.", 503);
  }
  return NextResponse.json({
    senhaInicial,
    reloginRequired: id === auth.user.id,
  }, {
    headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
  });
}
