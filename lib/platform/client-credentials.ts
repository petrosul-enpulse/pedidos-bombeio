import { randomBytes } from "node:crypto";

export function temporaryPassword() {
  // 240 bits de entropia; o resultado nao e persistido nem escrito em logs.
  return randomBytes(30).toString("base64url");
}
