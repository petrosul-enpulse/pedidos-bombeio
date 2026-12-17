import { NextResponse } from "next/server";

export const runtime = "nodejs";

// O acesso direto não usa vencimento de senha provisória. Nunca invalidar
// senhas de contas que já entraram no novo fluxo.
export async function POST() {
  return NextResponse.json({ codigo: "disabled" }, {
    status: 410, headers: { "Cache-Control": "no-store" },
  });
}
