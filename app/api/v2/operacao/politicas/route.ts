import { NextResponse } from "next/server";
import { requireOperacao, operacaoDatabaseError } from "@/lib/platform/operacao-server";
import { requireSameOrigin, readAdminBody, adminError } from "@/lib/platform/admin-server";
import { analisarContexto } from "@/lib/platform/parecer-worker.mjs";

export const maxDuration = 120;
export async function POST(request: Request) {
  const origin = requireSameOrigin(request);
  if (origin) return origin;
  const auth = await requireOperacao();
  if (!auth.ok) return auth.response;
  const admin = auth.identity.papel === "administrador";
  if (!admin && auth.identity.papel !== "gestor") return adminError("forbidden","Acesso restrito.",403);
  const b = await readAdminBody(request);
  if (!b || typeof b.prompt !== "string" || b.prompt.trim().length < 10 || b.prompt.length > 6000 ||
    !Array.isArray(b.regras) || !b.regras.length || b.regras.length > 20 ||
    !b.regras.every(r=>r && typeof r.produto==="string" && ["*","GAS_A","S10_A","S500_A"].includes(r.produto) &&
      typeof r.dias==="number" && r.dias>=0.01 && r.dias<=365 && typeof r.orientacao==="string" && r.orientacao.trim().length>=3 && r.orientacao.length<=500) ||
    !b.regras.some(r=>r.produto==="*") || new Set(b.regras.map(r=>r.produto)).size!==b.regras.length) return adminError("invalid","Confira o prompt, as regras e a referência em dias.",422);
  if (b.acao==="simular") {
    if (!["rotina","extraordinaria","ausente"].includes(String(b.caso))) return adminError("invalid","Caso inválido.",422);
    const { data: vigente, error } = await auth.db.from("ia_politicas").select("id,prompt,regras").eq("publicada",true).order("id",{ascending:false}).limit(1).single();
    if(error) return operacaoDatabaseError(error);
    const itens=[{item:"item",produto:"GAS_A",unidade:"m³",data:"2026-12-23",solicitado:100,previsao:b.caso==="extraordinaria"?200:30,
      justificativa:b.caso==="extraordinaria"?"Retirada extraordinária prevista de 200 m³.":null,
      saldo:b.caso==="ausente"?null:{ref:"saldo",atual:true,saldo_m3:300,media_dia:30,periodo:7,cobertura:10},
      historico:[{ref:"historico",solicitado:30,confirmado:30,status:"confirmado"}]}];
    try {
      const [atual,rascunho]=await Promise.all([analisarContexto(itens,vigente),analisarContexto(itens,b)]);
      return NextResponse.json({atual,rascunho});
    } catch { return adminError("gateway","Simulação indisponível. A política vigente foi preservada.",503); }
  }
  if(!admin) return adminError("forbidden","Somente administradores publicam ou salvam regras.",403);
  if(!["salvar","publicar"].includes(String(b.acao)) || !Number.isInteger(b.revisao)) return adminError("invalid","Ação inválida.",422);
  const { data,error }=await auth.db.rpc("ia_salvar_politica",{p_revisao:b.revisao,p_publicar:b.acao==="publicar",p_prompt:b.prompt,p_regras:b.regras,p_motivo:b.motivo??""});
  return error?operacaoDatabaseError(error):NextResponse.json({id:data});
}
