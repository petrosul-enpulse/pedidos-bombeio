"use client";
import {useState} from "react";
import {useRouter} from "next/navigation";

type Regra={produto:string;dias:number;orientacao:string};
type Versao={id:number;publicada:boolean;prompt:string;regras:Regra[];motivo:string;criada_em:string;autor:string|null};
type Resultado={recomendacao:string;resumo:string;modelo:string};
const produtos:Record<string,string>={"*":"Todos os produtos",GAS_A:"Gasolina A",S10_A:"Diesel S10 A",S500_A:"Diesel S500 A"};
export function Editor({versoes,vigente,admin}:{versoes:Versao[];vigente:Versao;admin:boolean}) {
  const router=useRouter();
  const inicial=versoes[0];
  const [prompt,setPrompt]=useState(inicial.prompt),[regras,setRegras]=useState(inicial.regras);
  const [motivo,setMotivo]=useState(""),[caso,setCaso]=useState("rotina");
  const [ocupado,setOcupado]=useState(false),[aviso,setAviso]=useState("");
  const [resultado,setResultado]=useState<{atual:Resultado;rascunho:Resultado}|null>(null);
  const [confirmar,setConfirmar]=useState(false);
  function alterar(i:number,patch:Partial<Regra>){setRegras(regras.map((r,n)=>i===n?{...r,...patch}:r));}
  async function executar(acao:string){
    setOcupado(true);setAviso("");setResultado(null);
    try{
      const response=await fetch("/api/v2/operacao/politicas",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({acao,revisao:inicial.id,prompt,regras,motivo,caso})});
      const data=await response.json();
      if(!response.ok)throw Error(data.mensagem||"Falha ao salvar.");
      if(acao==="simular")setResultado(data);
      else {setAviso("Versão "+data.id+" salva.");setConfirmar(false);router.refresh();}
    }catch(e){setAviso(e instanceof Error?e.message:"Falha na operação.");}
    finally{setOcupado(false);}
  }
  return <main className="platform-content"><div className="platform-page-heading"><div><span className="platform-kicker">Administração · Política vigente v{vigente.id}</span><h1>Regras do parecer da IA</h1><p>O agente recomenda. A equipe Enpulse decide os volumes.</p></div></div>
    <fieldset disabled={ocupado} style={{border:0,padding:0,margin:0}} onChange={()=>{setConfirmar(false);setResultado(null);}}>
    <section className="platform-card"><h2>Instruções da operação</h2><div className="platform-field"><label htmlFor="prompt">Prompt do agente</label><textarea id="prompt" rows={5} maxLength={6000} value={prompt} onChange={e=>setPrompt(e.target.value)}/></div>
    {regras.map((r,i)=><div className="platform-form-grid" key={i}>
      <div className="platform-field"><label htmlFor={"produto"+i}>Produto</label><select id={"produto"+i} value={r.produto} onChange={e=>alterar(i,{produto:e.target.value})}>{Object.entries(produtos).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></div>
      <div className="platform-field"><label htmlFor={"dias"+i}>Cobertura de referência (dias)</label><input id={"dias"+i} type="number" min="0.01" step="0.01" max="365" value={r.dias} onChange={e=>alterar(i,{dias:Number(e.target.value)})}/></div>
      <div className="platform-field"><label htmlFor={"regra"+i}>Orientação ao agente</label><textarea id={"regra"+i} maxLength={500} value={r.orientacao} onChange={e=>alterar(i,{orientacao:e.target.value})}/></div>
      {r.produto!=="*"&&<button type="button" onClick={()=>setRegras(regras.filter((_,n)=>n!==i))}>Remover regra</button>}</div>)}
    {regras.length<4&&<button className="platform-button platform-button-secondary" onClick={()=>setRegras([...regras,{produto:Object.keys(produtos).find(k=>!regras.some(r=>r.produto===k))!,dias:3,orientacao:"Considerar a previsão de saída."}])}>Adicionar regra por produto</button>}
    </section><section className="platform-section platform-card"><h2>Testar antes de publicar</h2><div className="platform-field"><label htmlFor="caso">Caso de teste</label><select id="caso" value={caso} onChange={e=>setCaso(e.target.value)}><option value="rotina">Saldo de 300 m³ e saída de 30 m³/dia</option><option value="extraordinaria">Previsão extraordinária de 200 m³</option><option value="ausente">Saldo indisponível</option></select></div>
    <button className="platform-button" onClick={()=>executar("simular")}>Simular com a G4OS</button>
    {resultado&&<div className="platform-form-grid">{[["Vigente",resultado.atual],["Rascunho",resultado.rascunho]].map(([nome,r])=>{const res=r as Resultado;return <article key={String(nome)}><h3>{String(nome)}</h3><strong>{res.recomendacao.replaceAll("_"," ")}</strong><p>{res.resumo}</p></article>;})}</div>}</section>
    {admin&&<section className="platform-section platform-card"><h2>Publicação</h2><div className="platform-field"><label htmlFor="motivo">Motivo da mudança</label><input id="motivo" maxLength={400} value={motivo} onChange={e=>setMotivo(e.target.value)}/></div>
    <button className="platform-button platform-button-secondary" onClick={()=>executar("salvar")}>Salvar rascunho</button>{" "}
    <button className="platform-button" disabled={!motivo.trim()} onClick={()=>confirmar?executar("publicar"):setConfirmar(true)}>{confirmar?"Confirmar publicação":"Publicar versão"}</button>
    {confirmar&&<div><p>Novos pedidos do piloto usarão esta versão. Pedidos já recebidos mantêm a anterior.</p><p>Prompt {prompt===vigente.prompt?"mantido":"alterado"} · Regras {JSON.stringify(regras)===JSON.stringify(vigente.regras)?"mantidas":"alteradas"}</p><details><summary>Comparar com o conteúdo vigente</summary><p>{vigente.prompt}</p>{vigente.regras.map(r=><p key={r.produto}>{produtos[r.produto]} · {r.dias} dias · {r.orientacao}</p>)}</details></div>}</section>}
    <section className="platform-section platform-card"><h2>Histórico de versões</h2>{versoes.map(v=><details key={v.id}><summary>Versão {v.id} · {v.publicada?"Publicada":"Rascunho"} · {new Date(v.criada_em).toLocaleString("pt-BR")}</summary><p>{v.motivo} · {v.autor??"Configuração inicial"}</p><p>{v.prompt}</p>{v.regras.map(r=><p key={r.produto}>{produtos[r.produto]} · {r.dias} dias · {r.orientacao}</p>)}<button type="button" onClick={()=>{setPrompt(v.prompt);setRegras(v.regras);setMotivo("Restaurar versão "+v.id);setConfirmar(false);setResultado(null);}}>Usar esta versão no editor</button></details>)}</section>
    </fieldset><p role="status">{ocupado?"Processando…":aviso}</p></main>;
}
