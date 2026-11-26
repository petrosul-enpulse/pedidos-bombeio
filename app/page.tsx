import { redirect } from "next/navigation";
import { platformConfigured } from "@/lib/platform/config";
import LegacyForm from "./legacy-form";

export default function HomePage() {
  if (process.env.NODE_ENV === "development") {
    redirect(platformConfigured() ? "/acesso" : "/demo");
  }
  // O corte da entrada pública em produção depende de migração e reconciliação.
  return <LegacyForm />;
}
