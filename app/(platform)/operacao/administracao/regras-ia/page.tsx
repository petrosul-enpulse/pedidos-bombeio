import { requireOperacao } from "@/lib/platform/operacao-server";
import { Editor } from "./editor";

export const dynamic = "force-dynamic";
export default async function RegrasIA() {
  const auth=await requireOperacao();
  if (!auth.ok || !["gestor","administrador"].includes(auth.identity.papel)) return <main className="platform-content"><h1>Acesso restrito</h1></main>;
  const query=()=>auth.db.from("ia_politicas").select("id,publicada,prompt,regras,motivo,criada_em,autor").order("id",{ascending:false});
  const [recentes,vigente]=await Promise.all([query().limit(50),query().eq("publicada",true).limit(1).single()]);
  if(recentes.error||vigente.error) return <main className="platform-content"><p role="alert">Falha ao consultar as versões da política.</p></main>;
  return <Editor key={recentes.data[0].id} versoes={recentes.data} vigente={vigente.data} admin={auth.identity.papel==="administrador"}/>;
}
