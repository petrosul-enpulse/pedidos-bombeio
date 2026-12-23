import test from "node:test";
import assert from "node:assert/strict";
import { validarParecer } from "./platform/parecer-worker.mjs";
const item = {item:"i",produto:"GAS",solicitado:5,historico:[{ref:"h"}],saldo:{atual:true,ref:"s"}};
const saida = {recomendacao:"pre_aprovar",resumo:"Compatível com o precedente.",achados:[{item:"i",texto:"Saldo atual e histórico compatíveis.",referencias:["h","s"]}]};
test("valida as referências do próprio item",()=>{
  assert.equal(validarParecer(saida,[item]).recomendacao,"pre_aprovar");
  assert.throws(()=>validarParecer({...saida,achados:[{...saida.achados[0],referencias:["outro"]}]},[item]));
});
test("saldo vencido requer revisão mesmo com parecer favorável",()=>{
  assert.equal(validarParecer(saida,[{...item,saldo:{...item.saldo,atual:false}}]).recomendacao,"revisar");
});
