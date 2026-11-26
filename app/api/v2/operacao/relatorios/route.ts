import { NextResponse } from "next/server";
import { adminError } from "@/lib/platform/admin-server";
import { requireOperacao } from "@/lib/platform/operacao-server";
import { loadReport, parseReportFilters, ReportError } from "@/lib/platform/reporting";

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
    if (!Number.isSafeInteger(page) || page < 1 || page > 1000) {
      return adminError("invalid", "Página inválida.", 422);
    }
    const report = await loadReport(auth.db, filters);
    const pageSize = 50;
    const totalRows = report.rows.length;
    return NextResponse.json({
      filters, bases: report.bases, summary: report.summary,
      rows: report.rows.slice((page - 1) * pageSize, page * pageSize),
      page, pageSize, totalRows,
      sugestao: "Indisponível: fórmula ainda não aprovada pela Enpulse.",
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof ReportError) return adminError(error.code, error.message, error.status);
    return adminError("unavailable", "Não foi possível gerar o relatório.", 503);
  }
}
