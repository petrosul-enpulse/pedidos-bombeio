import {requireSameOrigin,readAdminBody,adminError} from "@/lib/platform/admin-server";
import {requireOperacao,operacaoDatabaseError} from "@/lib/platform/operacao-server";
export async function POST(request:Request){
 const origin=requireSameOrigin(request);if(origin)return origin;
 const auth=await requireOperacao();if(!auth.ok)return auth.response;
 const body=await readAdminBody(request);
 if(!body)return adminError("invalid","Dados inválidos.",422);
 const {data,error}=await auth.db.rpc("importar_serie_saida",{p_cliente:body.clienteId,p_base:body.baseId,p_produto:body.produtoCodigo,
 p_coleta:body.coletadoEm,p_data:body.dataReferencia,p_origem:body.origem,p_saldo:body.saldoM3,p_saidas:body.saidas});
 return error?operacaoDatabaseError(error):Response.json({id:data});
}
