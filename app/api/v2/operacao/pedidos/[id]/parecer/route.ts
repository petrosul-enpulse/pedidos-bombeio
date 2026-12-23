import {after,NextResponse} from "next/server";
import {requireOperacao,operacaoDatabaseError} from "@/lib/platform/operacao-server";
import {requireSameOrigin} from "@/lib/platform/admin-server";
import {processarParecer} from "@/lib/platform/parecer-worker.mjs";
export async function POST(request:Request,{params}:{params:Promise<{id:string}>}){
  const origin=requireSameOrigin(request);
  if(origin)return origin;
  const auth=await requireOperacao();
  if(!auth.ok)return auth.response;
  const {id}=await params;
  const {error}=await auth.db.rpc("ia_reprocessar",{p_id:id});
  if(error)return operacaoDatabaseError(error);
  after(async()=>{await processarParecer(id);});
  return NextResponse.json({estado:"aguardando"},{status:202});
}
