import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { adminError, createPlatformAdminClient, readAdminBody, requireSameOrigin } from "@/lib/platform/admin-server";
import { temporaryPassword } from "@/lib/platform/client-credentials";
import { PLATFORM_SCHEMA, platformConfigured, platformEnvironment } from "@/lib/platform/config";
import { createPlatformServerClient } from "@/lib/platform/server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  if (!platformConfigured()) return adminError("unavailable", "Plataforma indisponível.", 503);
  const body = await readAdminBody(request);
  const currentPassword = body?.senhaAtual;
  const newPassword = body?.novaSenha;
  if (typeof currentPassword !== "string" || typeof newPassword !== "string" ||
    currentPassword.length > 256 || newPassword.length < 12 || newPassword.length > 256 ||
    currentPassword === newPassword) {
    return adminError("invalid", "Informe a senha temporária e uma nova senha diferente com pelo menos 12 caracteres.", 422);
  }
  const supabase = await createPlatformServerClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user || !user.email) return adminError("unauthorized", "Entre novamente para continuar.", 401);
  const db = supabase.schema(PLATFORM_SCHEMA);
  const [credential, membership] = await Promise.all([
    db.from("credenciais_cliente").select("estado,expira_em").eq("user_id", user.id).maybeSingle(),
    db.from("usuarios_cliente").select("cliente_id").eq("user_id", user.id).eq("ativo", true).limit(1),
  ]);
  if (credential.error || membership.error) return adminError("unavailable", "Não foi possível conferir seu acesso.", 503);
  if (!membership.data?.length || credential.data?.estado !== "pendente" ||
    new Date(credential.data.expira_em).getTime() <= Date.now()) {
    return adminError("forbidden", "A credencial não pode mais ser trocada. Contate a Enpulse.", 403);
  }
  const { url, key } = platformEnvironment();
  const verifier = createClient(url, key, { auth: {
    autoRefreshToken: false, persistSession: false, detectSessionInUrl: false,
  } });
  const checked = await verifier.auth.signInWithPassword({ email: user.email, password: currentPassword });
  if (checked.error || checked.data.user?.id !== user.id) {
    return adminError("invalid", "Senha temporária incorreta.", 422);
  }
  let adminClient: ReturnType<typeof createPlatformAdminClient>;
  try { adminClient = createPlatformAdminClient(); } catch {
    return adminError("unavailable", "Troca de senha indisponível.", 503);
  }
  const provaSha256 = createHash("sha256").update(currentPassword).digest("hex");
  const proof = await adminClient.schema(PLATFORM_SCHEMA)
    .rpc("verificar_senha_temporaria_cliente", {
      p_user_id: user.id, p_prova_sha256: provaSha256,
    });
  if (proof.error) return adminError("unavailable", "Não foi possível conferir a credencial temporária.", 503);
  if (proof.data !== true) return adminError("invalid", "Senha temporária incorreta ou vencida.", 422);
  const updated = await adminClient.auth.admin.updateUserById(user.id, { password: newPassword });
  if (updated.error) return adminError("unavailable", "Não foi possível atualizar a senha. Tente novamente.", 503);
  let completedError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const completed = await adminClient.schema(PLATFORM_SCHEMA)
      .rpc("concluir_troca_senha_cliente", {
        p_user_id: user.id, p_prova_sha256: provaSha256,
      });
    if (!completed.error) { completedError = null; break; }
    completedError = completed.error;
  }
  if (completedError) {
    // Uma resposta perdida pode esconder um commit bem-sucedido. Nunca
    // restaurar a senha provisoria quando o marcador pode estar concluido.
    const state = await adminClient.schema(PLATFORM_SCHEMA)
      .from("credenciais_cliente").select("estado").eq("user_id", user.id)
      .maybeSingle();
    if (!state.error && state.data?.estado === "trocada") {
      return NextResponse.json({ concluido: true }, {
        headers: { "Cache-Control": "private, no-store" },
      });
    }
    const blocked = await adminClient.schema(PLATFORM_SCHEMA)
      .rpc("bloquear_credencial_cliente", { p_user_id: user.id });
    if (!blocked.error && blocked.data === true) {
      const invalidated = await adminClient.auth.admin.updateUserById(user.id, {
        password: temporaryPassword(),
      });
      if (!invalidated.error) {
        await adminClient.schema(PLATFORM_SCHEMA)
          .rpc("confirmar_credencial_invalidada", { p_user_id: user.id });
      }
      return adminError("blocked", "A troca não foi concluída. Peça à Enpulse para reemitir sua credencial.", 503);
    }
    const finalState = await adminClient.schema(PLATFORM_SCHEMA)
      .from("credenciais_cliente").select("estado").eq("user_id", user.id)
      .maybeSingle();
    if (!finalState.error && finalState.data?.estado === "trocada") {
      return NextResponse.json({ concluido: true }, {
        headers: { "Cache-Control": "private, no-store" },
      });
    }
    return adminError("unavailable", "Não foi possível confirmar o estado da troca. O acesso permanece bloqueado; contate a Enpulse.", 503);
  }
  return NextResponse.json({ concluido: true }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
