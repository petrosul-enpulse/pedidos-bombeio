import { redirect } from "next/navigation";
import { getRequestUser } from "@/lib/platform/request-context";
import { TrocarSenhaForm } from "./trocar-senha-form";

export const dynamic = "force-dynamic";

export default async function TrocarSenhaPage() {
  const { user } = await getRequestUser();
  if (!user) redirect("/acesso");
  return <main className="platform-content"><div className="platform-page-heading">
    <div><span className="platform-kicker">Minha conta</span><h1>Trocar senha</h1>
      <p>Confirme sua senha atual para definir uma nova senha de acesso.</p></div>
  </div><TrocarSenhaForm email={user.email ?? ""} /></main>;
}
