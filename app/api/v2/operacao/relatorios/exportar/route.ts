import { adminError, readAdminBody, requireSameOrigin } from "@/lib/platform/admin-server";
import { operacaoDatabaseError, requireOperacao } from "@/lib/platform/operacao-server";
import { reportToCsv } from "@/lib/platform/report-csv";
import { loadReport, parseReportFilters, ReportError } from "@/lib/platform/reporting";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const auth = await requireOperacao();
  if (!auth.ok) return auth.response;
  const body = await readAdminBody(request);
  if (!body || typeof body.inicio !== "string" || typeof body.fim !== "string" ||
    (body.base != null && typeof body.base !== "string") ||
    (body.status != null && typeof body.status !== "string") ||
    (body.incluirSubstituidos != null && typeof body.incluirSubstituidos !== "boolean")) {
    return adminError("invalid", "Confira os filtros do relatório.", 422);
  }
  try {
    const params = new URLSearchParams({ inicio: body.inicio, fim: body.fim });
    if(typeof body.produto==="string") params.set("produto",body.produto);
    if (body.base) params.set("base", body.base);
    if (body.status) params.set("status", body.status);
    if (body.incluirSubstituidos) params.set("substituidos", "1");
    const filters = parseReportFilters(params);
    const report = await loadReport(auth.db, filters);
    if (report.summary.pedidosSemItens > 0) {
      return adminError("data_incomplete", "Há pedidos sem itens visíveis. Confira os dados antes de exportar.", 409);
    }
    const { error } = await auth.db.rpc("registrar_exportacao_relatorio", {
      p_inicio: filters.inicio, p_fim: filters.fim,
      p_base_id: filters.baseId, p_status: filters.status,
      p_incluir_substituidos: filters.incluirSubstituidos,
      p_quantidade_pedidos: report.summary.pedidos,
      p_quantidade_itens: report.rows.length,
    });
    if (error) return operacaoDatabaseError(error);
    return new Response(reportToCsv(report.rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="enpulse-relatorio-${filters.inicio}-${filters.fim}.csv"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    if (error instanceof ReportError) return adminError(error.code, error.message, error.status);
    return adminError("unavailable", "Não foi possível exportar o relatório.", 503);
  }
}
