import { NextResponse } from "next/server";

export const runtime = "nodejs";

// A criação antiga não conhecia programação nem bloqueava a janela. Clientes
// usam /api/v2/pedidos; mantemos a rota antiga como resposta explícita.
export async function POST() {
  return NextResponse.json({
    codigo: "gone",
    mensagem: "Este fluxo foi substituído. Atualize a página e use a programação vigente.",
  }, { status: 410, headers: { "Cache-Control": "no-store" } });
}
