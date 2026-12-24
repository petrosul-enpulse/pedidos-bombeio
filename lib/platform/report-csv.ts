import type { ReportRow } from "./reporting";

function cell(value: string | number | boolean | null) {
  if (value == null) return '""';
  const raw = typeof value === "boolean" ? (value ? "sim" : "não")
    : typeof value === "number" ? value.toFixed(3).replace(".", ",") : String(value);
  const safe = typeof value === "string" && /^\s*[=+@-]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function reportToCsv(rows: ReportRow[]) {
  const headings = [
    "Protocolo", "Cliente", "CNPJ", "Base", "Origem", "Data operacional (legado: data de envio)", "Data alvo",
    "Modo sexta", "Produto", "Unidade", "Solicitado m³", "Previsão saída m³",
    "Sugerido m³", "Decidido m³", "Diferença m³", "Situação",
    "Envio UTC", "Comunicação", "Canal Cliente informado", "Base confirmou",
    "Pedido anterior",
  ];
  const lines = [headings.map(cell).join(";")];
  for (const row of rows) {
    lines.push([
      row.protocolo, row.cliente, row.cnpj, row.base,
      row.origem === "legado" ? "Legado · data do envio" : "Plataforma",
      row.origem === "legado" ? row.dataEnvioLegado : row.dataOperacional,
      row.dataAlvo, row.modoVolume, row.produto, row.unidade,
      row.solicitado, row.previsaoSaida, null,
      row.decidido, row.diferenca, row.status,
      row.enviadoEm, row.comunicacao, row.canalCliente, row.confirmacaoBase,
      row.substitui,
    ].map((value) => cell(value)).join(";"));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
