import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Plataforma de Bombeio | Enpulse Energia",
  description: "Pedidos de bombeio, acompanhamento e operação da Enpulse Energia.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
