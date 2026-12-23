"use client";
import {useState} from "react";
import {useRouter} from "next/navigation";
export function Reprocessar({id}:{id:string}){
 const router=useRouter(),[ocupado,setOcupado]=useState(false),[erro,setErro]=useState("");
 async function enviar(){setOcupado(true);setErro("");try{
 const resposta=await fetch("/api/v2/operacao/pedidos/"+id+"/parecer",{method:"POST"});
 if(!resposta.ok)throw Error("Não foi possível reprocessar. Atualize o pedido.");
 router.refresh();
 }catch(e){setErro(e instanceof Error?e.message:"Falha na solicitação.");}finally{setOcupado(false);}}
 return <><button className="platform-button platform-button-secondary" disabled={ocupado} onClick={enviar}>Reprocessar parecer</button><span role="status">{erro}</span></>;
}
