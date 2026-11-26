import assert from "node:assert/strict";
import { reportToCsv } from "../lib/platform/report-csv.ts";

const csv = reportToCsv([{
  pedidoId: "demo", protocolo: "ENP-1", cliente: "=HYPERLINK(\"x\")",
  cnpj: "00000000000100", base: "Base Paulínia",
  dataOperacional: "2026-11-26", origem: "legado",
  dataEnvioLegado: "2026-11-19", dataAlvo: null,
  modoVolume: null, produto: "Gasolina A", unidade: "m³",
  solicitado: 10, previsaoSaida: 0, decidido: 7.5, diferenca: -2.5,
  status: "confirmado", enviadoEm: "2026-11-19T09:00:00Z",
  comunicacao: "enviada", canalCliente: false, confirmacaoBase: false,
  substitui: null,
}]);

assert.ok(csv.startsWith("\uFEFF"), "CSV tem BOM para planilhas");
assert.ok(csv.includes("\"'=HYPERLINK(\"\"x\"\")\""),
  "texto potencialmente executável é neutralizado");
assert.ok(csv.includes('"Legado · data do envio";"2026-11-19";""'),
  "legado usa a data de envio e deixa data alvo vazia");
assert.ok(csv.includes('"10,000";"0,000";"";"7,500";"-2,500"'),
  "zero declarado, sugestão ausente e diferença negativa ficam distintos");
console.log("CSV de relatório: origem, valores nulos e proteção de fórmulas verificados.");
