import { randomBytes, timingSafeEqual } from "node:crypto";

export function temporaryPassword() {
  // 240 bits de entropia; o resultado nao e persistido nem escrito em logs.
  return randomBytes(30).toString("base64url");
}

export function workerAuthorized(header: string | null, secret: string) {
  const received = header?.startsWith("Bearer ") ? header.slice(7) : "";
  const a = Buffer.from(received);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function credentialEmailConfigured() {
  return Boolean(process.env.RESEND_API_KEY && process.env.ENPULSE_EMAIL_FROM &&
    process.env.PLATFORM_PUBLIC_URL);
}

export function activationUrl() {
  const origin = process.env.PLATFORM_PUBLIC_URL;
  if (!origin) throw new Error("Origem publica nao configurada");
  const base = new URL(origin);
  if (base.protocol !== "https:" && base.hostname !== "localhost") {
    throw new Error("Origem publica invalida");
  }
  const url = new URL("/acesso/ativar", base);
  url.searchParams.set("fluxo", "cliente");
  return url.toString();
}

export function verificationLink(hashedToken: string, type: "signup" | "magiclink") {
  if (!hashedToken || !/^[A-Za-z0-9_-]+$/.test(hashedToken)) {
    throw new Error("Token de verificacao invalido");
  }
  const url = new URL(activationUrl());
  url.searchParams.set("token_hash", hashedToken);
  url.searchParams.set("type", type);
  return url.toString();
}

export function signInUrl() {
  const url = new URL(activationUrl());
  url.pathname = "/acesso";
  url.search = "";
  return url.toString();
}

export async function sendClientVerificationEmail(email: string, link: string,
  needsVerification = true) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.ENPULSE_EMAIL_FROM;
  if (!key || !from) return false;
  let url: URL;
  try {
    url = new URL(link);
    if (url.protocol !== "https:") return false;
  } catch { return false; }
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `enpulse-credencial-${randomBytes(16).toString("hex")}`,
      },
      body: JSON.stringify({
        from, to: [email], subject: needsVerification
          ? "Enpulse · confirme seu acesso ao portal de bombeio"
          : "Enpulse · nova credencial para o portal de bombeio",
        text: `A Enpulse preparou seu acesso ao portal de pedidos de bombeio.\n\n` +
          (needsVerification ? `Confirme seu e-mail por este link: ${url.toString()}\n\n`
            : `Entre no portal por este endereço: ${url.toString()}\n\n`) +
          `A senha temporaria sera entregue separadamente por um integrante da Enpulse. ` +
          `Depois de entrar, voce devera trocar a senha em ate 24 horas.\n\n` +
          `Se nao esperava este cadastro, entre em contato com a Enpulse.`,
      }),
      cache: "no-store",
    });
    return response.ok;
  } catch { return false; }
}
