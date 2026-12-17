import { NextResponse } from "next/server";
import { temporaryPassword } from "@/lib/platform/client-credentials";
import { adminDatabaseError, adminError, createPlatformAdminClient, emailValue, readAdminBody, requireAdministrator, requireSameOrigin, uuidArray } from "@/lib/platform/admin-server";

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
    return adminError("unavailable", "Provisionamento de contas indisponível.", 503);
  }
  let userId: string | undefined;
  let emailConfirmed = false;
  let senhaInicial: string | undefined;
  if (vincularExistente) {
    for (let page = 1; page <= 10; page++) {
      const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) return adminError("unavailable", "Não foi possível verificar a conta existente.", 503);
      const found = data.users.find((user) => user.email?.toLowerCase() === email);
      if (found) {
        if (found.app_metadata?.enpulse_bombeio !== true) {
          return adminError("conflict", "Esta conta não foi criada para a plataforma Enpulse.", 409);
        }
        userId = found.id;
        emailConfirmed = Boolean(found.email_confirmed_at);
        break;
      }
      if (data.users.length < 1000) break;
    }
    if (!userId) return adminError("not_found", "Não encontramos uma conta desta plataforma com este e-mail.", 404);
    const [customerLink, internalLink] = await Promise.all([
      auth.db.from("usuarios_cliente").select("user_id").eq("user_id", userId).limit(1),
      auth.db.from("usuarios_enpulse").select("user_id").eq("user_id", userId).maybeSingle(),
    ]);
    if (customerLink.error || internalLink.error) return adminError("unavailable", "Não foi possível conferir o acesso existente.", 503);
    if (customerLink.data?.length) return adminError("conflict", "Uma conta de cliente não pode ser vinculada à equipe interna.", 409);
    if (internalLink.data) return adminError("conflict", "Integrante já cadastrado. Edite ou reative o acesso existente.", 409);
    if (!emailConfirmed) {
      const confirmed = await adminClient.auth.admin.updateUserById(userId, { email_confirm: true });
      if (confirmed.error) return adminError("unavailable", "Não foi possível habilitar a conta existente.", 503);
    }
  } else {
    senhaInicial = temporaryPassword();
    const { data: created, error: createError } = await adminClient.auth.admin.createUser({
      email, password: senhaInicial, email_confirm: true,
      app_metadata: { enpulse_bombeio: true },
    });
    if (createError) {
      return createError.code === "email_exists" || createError.status === 422
        ? adminError("conflict", "Este e-mail já possui uma conta. Confira a identidade e vincule a conta existente.", 409)
        : adminError("unavailable", "Não foi possível criar a conta interna.", 503);
    }
    userId = created.user?.id;
  }
  if (!userId) return adminError("unavailable", "O provedor não confirmou a criação da conta.", 503);

  const { data, error } = await auth.db.rpc("admin_salvar_integrante", {
    p_user_id: userId,
    p_email: email,
    p_papel: papel,
    p_ativo: true,
    p_base_ids: baseIds,
  });
  if (error) {
    if (vincularExistente) return adminDatabaseError(error);
    // A escrita pode ter sido confirmada mesmo que a resposta se perca.
    const membership = await auth.db.from("usuarios_enpulse").select("user_id")
      .eq("user_id", userId).maybeSingle();
    if (membership.error || !membership.data) {
      return adminError("link_pending", "A conta foi criada sem vínculo. Use Vincular conta existente e depois Gerar nova senha.", 503);
    }
  }
  return NextResponse.json({ integrante: data, ...(senhaInicial ? { senhaInicial } : {}) }, {
    status: 201,
    headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
  });
}
