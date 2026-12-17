import { NextResponse } from "next/server";

export const runtime = "nodejs";

// O envio automático de e-mails está desativado nesta fase da plataforma.
export async function POST() {
  return NextResponse.json({ codigo: "disabled" }, {
    status: 410, headers: { "Cache-Control": "no-store" },
  });
}
