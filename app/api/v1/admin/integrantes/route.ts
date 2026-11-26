import { NextResponse } from "next/server";
import { adminDatabaseError, adminError, createPlatformAdminClient, emailValue, inviteError, readAdminBody, requireAdministrator, requireSameOrigin, uuidArray } from "@/lib/platform/admin-server";

export const runtime = "nodejs";

const PAPEIS = new Set(["leitura", "operador", "gestor", "administrador"]);

export async function POST(request: Request) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const auth = await requireAdministrator();
  if (!auth.ok) return auth.response;
  const body = await readAdminBody(request);
  const email = emailValue(body?.email);
  const papel = body?.papel;
  const baseIds = uuidArray(body?.baseIds);
  const vincularExistente = body?.vincularExistente === true;
  if (!email || typeof papel !== "string" || !PAPEIS.has(papel) || !baseIds ||
    (papel !== "administrador" && baseIds.length === 0) ||
    (body?.vincularExistente !== undefined && typeof body.vincularExistente !== "boolean")) {
    return adminError("invalid", "Informe e-mail, papel e bases autorizadas.", 422);
  }
  const { data: existing, error: existingError } = await auth.db.from("usuarios_enpulse")
    .select("user_id").eq("email", email).maybeSingle();
  if (existingError) return adminError("unavailable", "Não foi possível conferir o cadastro.", 503);
  if (existing) return adminError("conflict", "Integrante já cadastrado. Edite ou reative o acesso existente.", 409);

  let adminClient: ReturnType<typeof createPlatformAdminClient>;
  try { adminClient = createPlatformAdminClient(); } catch {
    return adminError("unavailable", "Provisionamento de convites indisponível.", 503);
  }
  let userId: string | undefined;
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
    const { data: customerLink, error: customerError } = await auth.db.from("usuarios_cliente")
      .select("user_id").eq("user_id", userId).eq("ativo", true).limit(1);
    if (customerError) return adminError("unavailable", "Não foi possível conferir o acesso existente.", 503);
    if (customerLink?.length) return adminError("conflict", "Uma conta de cliente ativa não pode ser vinculada à equipe interna.", 409);
  } else {
    const baseUrl = process.env.PLATFORM_PUBLIC_URL || new URL(request.url).origin;
    const { data: invited, error: invitationError } = await adminClient.auth.admin.inviteUserByEmail(email, {
      redirectTo: new URL("/acesso/ativar", baseUrl).toString(),
    });
    if (invitationError) return inviteError(invitationError);
    userId = invited.user?.id;
  }
  if (!userId) return adminError("invite_failed", "O provedor não confirmou o convite.", 503);

  const { data, error } = await auth.db.rpc("admin_salvar_integrante", {
    p_user_id: userId,
    p_email: email,
    p_papel: papel,
    p_ativo: true,
    p_base_ids: baseIds,
  });
  if (error) {
    if (vincularExistente) return adminDatabaseError(error);
    // O Auth pode ter enviado o e-mail. O acesso só nasce após o vínculo.
    return adminError("link_pending", "Convite enviado, mas o acesso não foi concluído. Tente novamente; se a pessoa já confirmou o e-mail, use Vincular conta existente verificada.", 503);
  }
  return NextResponse.json({ integrante: data }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
