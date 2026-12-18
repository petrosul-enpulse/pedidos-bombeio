import { adminError } from "@/lib/platform/admin-server";

export const runtime = "nodejs";

export async function POST() {
  return adminError("gone", "A programação manual foi substituída pela janela automática.", 410);
}
