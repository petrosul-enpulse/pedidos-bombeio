import { NextResponse } from "next/server";
import { adminError } from "@/lib/platform/admin-server";
import { requireOperacao } from "@/lib/platform/operacao-server";
import { loadReportPage, parseReportFilters, ReportError } from "@/lib/platform/reporting";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireOperacao();
  if (!auth.ok) return auth.response;
  try {
    const url = new URL(request.url);
    const filters = parseReportFilters(url.searchParams);
    const pageRaw = url.searchParams.get("pagina") ?? "1";
    const page = Number(pageRaw);
    return NextResponse.json(await loadReportPage(auth.db, filters, page),
      { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof ReportError) return adminError(error.code, error.message, error.status);
    return adminError("unavailable", "Não foi possível gerar o relatório.", 503);
  }
}
