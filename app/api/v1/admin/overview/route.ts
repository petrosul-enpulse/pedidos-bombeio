import { NextResponse } from "next/server";
import { adminError, requireAdministrator } from "@/lib/platform/admin-server";
import { loadAdminOverview } from "@/lib/platform/admin-overview";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAdministrator();
  if (!auth.ok) return auth.response;
  try {
    return NextResponse.json(await loadAdminOverview(auth.db), { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return adminError("unavailable", "Não foi possível carregar os cadastros.", 503);
  }
}
