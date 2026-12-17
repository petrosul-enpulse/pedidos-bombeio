import { NextResponse } from "next/server";

export const runtime = "nodejs";

// A troca antiga dependia de credenciais provisórias e podia invalidar uma
// senha direta. A redefinição agora é feita na Administração.
export async function POST() {
  return NextResponse.json({
    codigo: "disabled", mensagem: "Peça à Enpulse para redefinir sua senha.",
  }, { status: 410, headers: { "Cache-Control": "no-store" } });
}
