import type { ReactNode } from "react";
import { DemoProvider } from "./demo-provider";
import { DemoShell } from "./demo-shell";
import "./demo.css";

export const metadata = {
  title: "Demonstração da plataforma | Enpulse Energia",
  robots: { index: false, follow: false },
};

export default function DemoLayout({ children }: { children: ReactNode }) {
  return (
    <DemoProvider>
      <DemoShell>{children}</DemoShell>
    </DemoProvider>
  );
}
