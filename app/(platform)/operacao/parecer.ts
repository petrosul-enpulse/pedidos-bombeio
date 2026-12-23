export const rotulos: Record<string,string> = {
  pre_aprovar:"Pré-aprovar", pre_reprovar:"Pré-reprovar", revisar:"Revisão necessária",
  aguardando:"Aguardando", processando:"Analisando", indisponivel:"Indisponível", encerrado:"Encerrado"
};
export const filtrosParecer = Object.keys(rotulos);
type Parecer = {estado:string; recomendacao:string|null};
export function rotuloParecer(value: Parecer | Parecer[] | null) {
  const parecer = Array.isArray(value) ? value[0] : value;
  return parecer ? rotulos[parecer.recomendacao || parecer.estado] : "Sem parecer";
}
