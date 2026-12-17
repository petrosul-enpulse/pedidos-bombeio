import { NextResponse } from "next/server";
import { createPlatformAdminClient } from "@/lib/platform/admin-server";
import { temporaryPassword, workerAuthorized } from "@/lib/platform/client-credentials";
import { PLATFORM_SCHEMA } from "@/lib/platform/config";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const token = process.env.CREDENTIAL_WORKER_TOKEN;
  if (!token || token.length < 32) {
    return NextResponse.json({ codigo: "unavailable" }, { status: 503 });
  }
  if (!workerAuthorized(request.headers.get("authorization"), token)) {
    return NextResponse.json({ codigo: "unauthorized" }, { status: 401 });
  }
  let admin: ReturnType<typeof createPlatformAdminClient>;
  try { admin = createPlatformAdminClient(); } catch {
    return NextResponse.json({ codigo: "unavailable" }, { status: 503 });
  }
  const db = admin.schema(PLATFORM_SCHEMA);
  const reserved = await db.rpc("reservar_credenciais_vencidas", { p_limite: 25 });
  if (reserved.error) return NextResponse.json({ codigo: "queue_error" }, { status: 503 });
  let invalidated = 0;
  let failed = 0;
  for (const credential of (reserved.data ?? []) as { user_id: string }[]) {
    // A senha que substitui a provisoria nunca e entregue a pessoa alguma.
    const changed = await admin.auth.admin.updateUserById(credential.user_id, {
      password: temporaryPassword(),
    });
    if (changed.error) { failed++; continue; }
    const confirmed = await db.rpc("confirmar_credencial_invalidada", {
      p_user_id: credential.user_id,
    });
    if (confirmed.error || confirmed.data !== true) failed++;
    else invalidated++;
  }
  return NextResponse.json({ invalidated, failed }, {
    status: failed ? 503 : 200,
    headers: { "Cache-Control": "no-store" },
  });
}
